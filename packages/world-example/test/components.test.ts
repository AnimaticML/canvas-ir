import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { componentStatus } from "@canvas-ir/world-document";
import { AuthoringDocument } from "../src/authoring";
import { BreakableBoard } from "../src/breakable";
import { breakableV1, breakableV11, commitBreak } from "../src/breakable-component";
import { breakableSpec } from "../src/breakable-spec";

const pinned = await Bun.file(
  new URL("../fixtures/breakable-pinned.world", import.meta.url),
).text();

const legacy = await Bun.file(new URL("../fixtures/breakable.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

function segments(source: string): number {
  const board = BreakableBoard.open(source, wasm);
  try {
    return board.read().wall.segments.length;
  } finally {
    board.dispose();
  }
}

function commit(authoring: AuthoringDocument): void {
  authoring.change((builder, world) => {
    commitBreak(builder, world, "clay-screen");
  });
}

function setThreshold(authoring: AuthoringDocument): void {
  authoring.change((builder) => {
    builder.set("clay-screen", ["parameters", "threshold"], 4);
  });
}

/** The edited scene: the sled moved, then the break committed with version 1.1. */
function committed() {
  const authoring = new AuthoringDocument(pinned, [breakableV11]);
  authoring.move("sled", { x: 0.2, y: 0, z: -2.4 });
  commit(authoring);
  return authoring;
}

test("version 1.1 reads a wall pinned at 1.0, and the commit moves the pin in one change", () => {
  const authoring = new AuthoringDocument(pinned, [breakableV11]);
  expect(componentStatus(authoring.world, [breakableV11]).get("clay-screen")).toMatchObject({
    state: "supported",
    sameImplementation: false,
  });
  const edited = committed();
  const saved = edited.exportSource();
  const reopened = new AuthoringDocument(saved, [breakableV11]).world;
  expect([...reopened.entities.keys()]).toEqual(["clay-screen", "sled"]);
  expect(reopened.components.get("breakable")).toEqual({
    id: "breakable",
    name: "canvas-ir.breakable",
    declaration: "1.1.0",
    implementation: "1.1.0",
  });
  expect(reopened.entities.get("clay-screen")?.parameters?.broken).toBe(true);
  expect(reopened.entities.get("sled")?.position).toEqual({ x: 0.2, y: 0, z: -2.4 });
  // The host rebuilds runtime state from the authored break: the passage starts open.
  expect(segments(pinned)).toBe(3);
  expect(segments(saved)).toBe(2);

  edited.undo();
  expect(edited.world.components.get("breakable")?.declaration).toBe("1.0.0");
  expect(edited.world.entities.get("clay-screen")?.parameters?.broken).toBeUndefined();
  expect(edited.world.entities.get("sled")?.position.x).toBe(0.2);
});

test("an older host reports the newer pin, keeps its data and allows unrelated edits", () => {
  const saved = committed().exportSource();
  const older = new AuthoringDocument(saved, [breakableV1]);
  const status = componentStatus(older.world, [breakableV1]).get("clay-screen");
  expect(status).toMatchObject({
    state: "incompatible",
    reason: "canvas-ir.breakable 1.1.0 was saved; installed 1.0.0 cannot read it",
  });
  older.move("sled", { x: -0.4, y: 0, z: -2.4 });
  expect(() => {
    setThreshold(older);
  }).toThrow("clay-screen cannot be changed");
  const kept = new AuthoringDocument(older.exportSource(), [breakableV11]).world;
  expect(kept.entities.get("clay-screen")?.parameters).toMatchObject({
    broken: true,
    threshold: 2.2,
  });
  expect(kept.entities.get("sled")?.position.x).toBe(-0.4);
  expect(() => breakableSpec(saved, [breakableV1])).toThrow("installed 1.0.0 cannot read it");
});

test("a host without the component reports it missing and still preserves it", () => {
  const authoring = new AuthoringDocument(pinned);
  expect(componentStatus(authoring.world, []).get("clay-screen")).toMatchObject({
    state: "missing",
    reason: "canvas-ir.breakable is not installed",
  });
  authoring.move("sled", { x: 1, y: 0, z: -2.4 });
  expect(() => {
    commit(authoring);
  }).toThrow("canvas-ir.breakable is not installed");
  const reopened = new AuthoringDocument(authoring.exportSource()).world;
  expect(reopened.components.get("breakable")?.declaration).toBe("1.0.0");
  const original = new AuthoringDocument(pinned).world.entities.get("clay-screen");
  expect(reopened.entities.get("clay-screen")?.parameters).toEqual(original?.parameters ?? {});
});

test("an unpinned version 1 wall is read as 1.0 and gains a pin when the break is committed", () => {
  expect(segments(legacy)).toBe(3);
  const authoring = new AuthoringDocument(legacy, [breakableV11]);
  commit(authoring);
  expect(authoring.world.entities.get("clay-screen")?.componentId).toBe("breakable");
  expect(segments(authoring.exportSource())).toBe(2);
});

test("a 1.0 wall with a property only 1.1 knows is invalid under 1.0", () => {
  const source = pinned.replace('"threshold":2.2', '"threshold":2.2,"broken":true');
  expect(
    componentStatus(new AuthoringDocument(source).world, [breakableV1]).get("clay-screen"),
  ).toMatchObject({ state: "invalid", problems: ['broken: unknown property "broken"'] });
});
