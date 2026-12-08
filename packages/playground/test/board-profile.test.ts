import { expect, test } from "bun:test";
import { serializeDocument } from "canvas-ir";
import type { IRDocument } from "canvas-ir";
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { WorldPreview } from "@canvas-ir/world-example/preview";
import { openWorldSource, projectWorld, worldToSource } from "@canvas-ir/world-document";
import {
  emptyLayout,
  openBoard,
  openBoardLayout,
  saveBoardLayout,
} from "../src/world/board-layout";
import { resolveDrawing } from "../src/world/board-source";

const fixture = await Bun.file(new URL("../fixtures/board-profile.world", import.meta.url)).text();

function unwrap<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) {
    throw new Error("Expected a valid World");
  }
  return result.value;
}

function drawing(layout: { drawings: IRDocument[] | null }, root: string): IRDocument {
  const found = layout.drawings?.find(({ groups }) => groups?.[0]?.id === root);
  if (!found) {
    throw new Error(`Missing drawing ${root}`);
  }
  return found;
}

test("the board reads its profile and reports what it keeps without showing", () => {
  const { layout, notes } = openBoard(fixture);
  expect(layout.content.Badge).toEqual({ x: 640, y: 80 });
  expect(layout.samples["sample:visits"]?.visits).toHaveLength(12);
  expect(layout.drawings?.map((item) => item.groups?.[0]?.id)).toEqual(["note", "ink", "link"]);
  expect(drawing(layout, "link").groups?.[0]?.meta?.connector).toMatchObject({
    from: { key: "board:note" },
    to: { key: "board:ink" },
  });
  expect(notes).toEqual([
    { id: "photo", tag: "resource", reason: "<resource> is not a board element" },
    { id: "photo-frame", tag: "entity", reason: 'kind "image" is not a board component' },
  ]);
  expect(saveBoardLayout(layout)).toBe(fixture);
});

test("drawings are World elements: one per group and operation, with stable IDs", () => {
  const world = unwrap(projectWorld(unwrap(openWorldSource(fixture))));
  expect(world).toMatchObject({ profile: "canvas-ir.board@1", units: "px", y: "down" });
  expect(world.entities.get("drawing:note")?.drawingId).toBe("drawing:note/ir");
  expect(fixture).toContain('<op id="ink/o0" kind="stroke" group="ink"');
  expect(world.resources.get("photo")).toBe("assets/missing-photo.png");
});

test("the World editor opens the board, moves by ID and the board follows", () => {
  const authoring = new AuthoringDocument(fixture);
  const preview = new WorldPreview(authoring.world);
  expect(preview.unsupported.map(({ id }) => id)).toContain("sample:visits");
  preview.dispose();
  authoring.move("sample:visits", { x: 300, y: 420 });
  authoring.move("drawing:note", { x: 40, y: -20 });
  const { layout, notes } = openBoard(authoring.exportSource());
  expect(layout.samples["sample:visits"]?.position).toEqual({ x: 300, y: 420 });
  const note = drawing(layout, "note");
  expect(note.ops[0]?.transform).toMatchObject({ e: 40, f: -20 });
  // The arrow holds its ends by key, so the board draws it again to the moved note.
  expect(drawing(layout, "link").groups?.[0]?.meta?.connector).toMatchObject({
    from: { key: "board:note" },
  });
  expect(notes).toHaveLength(2);
  // Saved by the board again, the offset is in the operations and the entity is back at the origin.
  const resaved = unwrap(projectWorld(unwrap(openWorldSource(saveBoardLayout(layout)))));
  expect(resaved.entities.get("drawing:note")?.position).toEqual({ x: 0, y: 0 });
  expect(resaved.entities.get("photo-frame")?.resourceId).toBe("photo");
});

test("a version 1 board file with a packed drawing and marker entities still opens", () => {
  const sketch: IRDocument = {
    version: 1,
    groups: [
      { id: "old", meta: { source: "drawn" } },
      { id: "part", parent: "old" },
    ],
    ops: [],
  };
  const entity = (id: string, kind: string, parameters: object) =>
    `<entity id="${id}" kind="${kind}"><script type="application/json">${JSON.stringify({ position: { x: 0, y: 0 }, parameters })}</script></entity>`;
  const source = `<world id="playground-board" version="1" space="2d">${[
    entity("inventory:playground-board", "inventory", { name: "playground-board" }),
    entity("removed:Star", "removed", { name: "Star" }),
    entity("drawings:playground-board", "drawings", { name: "playground-board" }),
    entity("drawing:old", "drawing", { name: "old", document: serializeDocument(sketch) }),
  ].join("")}</world>`;
  const { layout, notes } = openBoard(source);
  expect(notes).toEqual([]);
  expect(layout).toMatchObject({ inventory: true, removed: ["Star"], drawings: [sketch] });
  const upgraded = saveBoardLayout(layout);
  expect(upgraded).toContain('profile="canvas-ir.board@1"');
  expect(upgraded).not.toContain("serializeDocument");
  const reopened = openBoard(upgraded).layout;
  expect(reopened.drawings).toEqual([resolveDrawing(sketch)]);
  expect(reopened.drawings?.[0]?.groups?.[1]).toEqual({ id: "old/part", parent: "old" });
  expect(saveBoardLayout(reopened)).toBe(upgraded);
  expect(worldToSource(unwrap(openWorldSource(upgraded)))).toBe(upgraded);
  expect(emptyLayout().preserved).toBeUndefined();
});

test("opens another 2D World, keeping and reporting what the board does not read", () => {
  const source = `<world id="cinema" version="1" space="2d">
    <entity id="visitor" kind="person" position.x="1.6" position.y="2.6" />
    <entity id="content:Badge" kind="content" position.x="5" position.y="6">
      <script type="application/json">{"parameters":{"name":"Badge"}}</script>
    </entity>
  </world>`;
  const { layout, notes } = openBoard(source);
  expect(layout.content.Badge).toEqual({ x: 5, y: 6 });
  expect(notes).toEqual([
    { id: "visitor", tag: "entity", reason: 'kind "person" is not a board component' },
  ]);
  layout.content.Badge = { x: 50, y: 60 };
  const saved = openWorldSource(saveBoardLayout(layout));
  if (!saved.ok) {
    throw new Error("Expected a Codec world");
  }
  const world = projectWorld(saved.value);
  expect(world.ok && world.value.id).toBe("cinema");
  expect(world.ok && world.value.entities.get("visitor")?.position).toEqual({ x: 1.6, y: 2.6 });
  expect(world.ok && world.value.profile).toBe("canvas-ir.board@1");
  expect(() => openBoardLayout('<world id="other" version="2" space="3d" />')).toThrow(
    "Expected a 2D board",
  );
});
