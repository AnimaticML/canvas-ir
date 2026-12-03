import { expect, test } from "bun:test";
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import {
  emptyLayout,
  openBoardLayout,
  readLegacyLayout,
  saveBoardLayout,
} from "../src/world/board-layout";

test("converts a saved Playground layout to .world with stable placements and removals", () => {
  const layout = readLegacyLayout(
    JSON.stringify({
      version: 1,
      content: { "graph paper": { x: 20, y: 35 } },
      windows: { pelican: { x: -30, y: 10 } },
      icons: { pelican: { x: 3, y: 6 } },
      removed: ["buttons"],
      drawings: [],
    }),
  );
  const saved = saveBoardLayout(layout);
  const table = openWorldSource(saved);
  if (!table.ok) {
    throw new Error("Expected a Codec world");
  }
  const world = projectWorld(table.value);
  if (!world.ok) {
    throw new Error("Expected a valid World document");
  }
  expect(world.value.entities.get("content:graph%20paper")?.position).toEqual({ x: 20, y: 35 });
  expect(world.value.entities.has("windows:pelican")).toBe(true);
  expect(world.value.entities.has("icons:pelican")).toBe(true);
  expect(openBoardLayout(saved)).toEqual(layout);
  const authored = new AuthoringDocument(saved);
  authored.move("content:graph%20paper", { x: 70, y: 10 });
  expect(openBoardLayout(authored.exportSource()).content["graph paper"]).toEqual({ x: 70, y: 10 });
});

test("preserves the state before a board has saved its own drawings", () => {
  const clean = emptyLayout();
  expect(openBoardLayout(saveBoardLayout(clean))).toEqual(clean);
});

test("rejects files intended for another World host", () => {
  expect(() => openBoardLayout('<world id="other" version="1" space="2d" />')).toThrow(
    "Expected a 2D Playground board",
  );
});

test("preserves drawn groups and connector references through Codec source", () => {
  const layout = emptyLayout();
  layout.drawings = [
    { version: 1, ops: [], groups: [{ id: "note & ink", meta: { source: "drawn" } }] },
    {
      version: 1,
      ops: [],
      groups: [{ id: "link", meta: { connector: { from: "note & ink", to: "content:buttons" } } }],
    },
  ];
  expect(openBoardLayout(saveBoardLayout(layout))).toEqual(layout);
});
