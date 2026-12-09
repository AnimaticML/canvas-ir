import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { projectWorld, openWorldSource } from "@canvas-ir/world-document";
import { bodiesOf } from "../src/body-component";
import { createPlay } from "../src/play";
import type { MoveTo } from "../src/play";

const source = await Bun.file(new URL("../fixtures/play.world", import.meta.url)).text();

const older = await Bun.file(new URL("../fixtures/breakable.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

function world(text: string) {
  const table = openWorldSource(text);
  if (!table.ok) {
    throw new Error("Expected a valid World");
  }
  const snapshot = projectWorld(table.value);
  if (!snapshot.ok) {
    throw new Error("Expected a valid World");
  }
  return snapshot.value;
}

test("bodies are authored as child elements, and files without them keep their kind's physics", () => {
  const bodies = bodiesOf(world(source));
  expect([...bodies.keys()].sort()).toEqual(["barrier", "token"]);
  expect(bodies.get("token")).toEqual({
    mass: 1,
    friction: 0,
    restitution: 0,
    collider: { shape: "box", size: 0.4 },
  });
  expect(bodiesOf(world(older)).get("sled")).toMatchObject({ mass: 1, collider: { size: 0.4 } });
});

test("a body with invalid data is refused, not guessed", () => {
  const capsule = source.replace('"shape":"box","size":0.4', '"shape":"capsule","radius":0.2');
  expect(() => bodiesOf(world(capsule))).toThrow("A capsule collider needs height");
  const newer = source.replace('declaration="1.0.0"', 'declaration="2.0.0"');
  expect(() => bodiesOf(world(newer))).toThrow("installed 1.0.0, 1.1.0 cannot read it");
});

function travel(text: string): number {
  const { session } = createPlay(text, wasm);
  try {
    const intent: MoveTo = {
      actionId: "go",
      kind: "move-to",
      objectId: "token",
      destinationId: "goal",
    };
    session.submit({ tick: 1, intent });
    session.advanceToTick(60);
    return session.read().state.find(({ id }) => id === "token")?.position.x ?? Number.NaN;
  } finally {
    session.dispose();
  }
}

test("the simulation uses the authored body", () => {
  expect(travel(source)).toBeGreaterThan(-1);
  // A token authored as static (mass 0) stays where it is.
  expect(travel(source.replace('"mass":1', '"mass":0'))).toBe(-2);
  const ball = source.replace('"shape":"box","size":0.4', '"shape":"sphere","radius":0.2');
  expect(travel(ball)).toBeGreaterThan(-1);
});
