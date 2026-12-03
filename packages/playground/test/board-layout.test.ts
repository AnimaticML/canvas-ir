import { expect, test } from "bun:test";
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import {
  emptyLayout,
  openBoardLayout,
  readLegacyLayout,
  saveBoardLayout,
} from "../src/world/board-layout";
import { BoardStorage } from "../src/world/board-storage";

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

function browserStorage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem(key: string, value: string) {
      values.set(key, value);
    },
    removeItem(key: string) {
      values.delete(key);
    },
  };
}

test("autosave migrates a legacy board and gives subsequent World saves priority", () => {
  const storage = browserStorage();
  const board = new BoardStorage(() => storage);
  const legacy = emptyLayout();
  legacy.content.Badge = { x: 30, y: 40 };
  storage.setItem("canvasIrLayout", JSON.stringify(legacy));
  const edited = board.read();
  expect(edited).toEqual(legacy);

  edited.content.Badge = { x: 90, y: 10 };
  board.write(edited);
  const saved = storage.getItem("canvasIrPlaygroundWorld");
  expect(saved).toContain("<world");
  expect(openBoardLayout(saved ?? "")).toEqual(edited);
  expect(new BoardStorage(() => storage).read()).toEqual(edited);
  expect(storage.getItem("canvasIrLayout")).toBe(JSON.stringify(legacy));

  board.clear();
  expect(board.read()).toEqual(emptyLayout());
});

test("an unreadable World autosave leaves the legacy board available", () => {
  const storage = browserStorage();
  const legacy = emptyLayout();
  legacy.removed.push("Star");
  storage.setItem("canvasIrLayout", JSON.stringify(legacy));
  storage.setItem("canvasIrPlaygroundWorld", "incomplete");
  expect(new BoardStorage(() => storage).read()).toEqual(legacy);
});
