import { expect, test } from "bun:test";
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import {
  addBoardSample,
  emptyLayout,
  materializeBoard,
  readBoardComponent,
  openBoardLayout,
  readLegacyLayout,
  saveBoardLayout,
  writeMorphBlend,
  writeTextFlow,
} from "../src/world/board-layout";
import { morphWidget } from "../src/world/board-widgets";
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

test("reports a valid resource declaration before the host replaces its autosave", () => {
  const memory = browserStorage();
  const storage = new BoardStorage(() => memory);
  const current = emptyLayout();
  current.removed.push("Star");
  storage.write(current);
  const source =
    '<world id="playground-board" version="1" space="2d"><resource id="asset" uri="assets/demo.glb" /></world>';
  expect(openWorldSource(source).ok).toBe(true);
  expect(() => {
    storage.write(openBoardLayout(source));
  }).toThrow("cannot open resource");
  expect(storage.read()).toEqual(current);
});

test("reopening an explicit inventory ignores changes to the default collage", () => {
  const legacy = emptyLayout();
  legacy.removed.push("Star");
  legacy.drawings = [{ version: 1, ops: [], groups: [{ id: "agent-mark" }] }];
  const migrated = materializeBoard(legacy, {
    content: { Badge: { x: 10, y: 20 }, Star: { x: 20, y: 30 } },
    icons: { morph: { x: 30, y: 40 } },
    windows: { morph: { x: 40, y: 50 } },
  });
  const file = saveBoardLayout(migrated);
  const reopened = materializeBoard(openBoardLayout(file), {
    content: { Controls: { x: 100, y: 100 } },
    icons: { graph: { x: 200, y: 200 } },
    windows: { morph: { x: 300, y: 300 } },
  });
  expect(reopened).toEqual(migrated);
  expect(readBoardComponent(reopened, "icons:morph")).toEqual({
    id: "icons:morph",
    kind: "icons",
    component: "morph",
    position: { x: 30, y: 40 },
  });
  expect(readBoardComponent(reopened, "content:Star")).toBeUndefined();
  expect(readBoardComponent(reopened, "icons:graph")).toBeUndefined();
});

test("a Morph blend is authored on its icon and survives opening the World file", () => {
  const layout = emptyLayout();
  layout.icons.morph = { x: 1, y: 2 };
  writeMorphBlend(layout, 0.35);
  const reopened = openBoardLayout(saveBoardLayout(layout));
  expect(reopened.morphBlend).toBe(0.35);
  expect(readBoardComponent(reopened, "icons:morph")).toMatchObject({ blend: 0.35 });
  expect(() => {
    writeMorphBlend(reopened, 2);
  }).toThrow("between 0 and 1");
  expect(reopened.morphBlend).toBe(0.35);
});

test("two Morph instances keep their IDs, positions and separate parameters", () => {
  const board = emptyLayout();
  board.icons.morph = { x: 1, y: 2 };
  board.widgets["widget:second"] = morphWidget("widget:second", { x: 3, y: 4 }, 0.7);
  writeMorphBlend(board, 0.25);
  const reopened = openBoardLayout(saveBoardLayout(board));
  writeMorphBlend(reopened, 0.8, "widget:second");
  expect(readBoardComponent(reopened, "icons:morph")).toMatchObject({ blend: 0.25 });
  expect(readBoardComponent(reopened, "widget:second")).toEqual({
    id: "widget:second",
    kind: "widget",
    component: "morph",
    position: { x: 3, y: 4 },
    blend: 0.8,
  });
  delete reopened.widgets["widget:second"];
  expect(
    readBoardComponent(openBoardLayout(saveBoardLayout(reopened)), "widget:second"),
  ).toBeUndefined();
});

test("authored sample references and deletions round-trip independently of built-in content", () => {
  const board = emptyLayout();
  board.content.Badge = { x: 20, y: 30 };
  const first = { id: "sample:first", component: "Badge", position: { x: -80, y: 40 } };
  const second = { id: "sample:second", component: "Badge", position: { x: 120, y: 200 } };
  board.samples[first.id] = first;
  board.samples[second.id] = second;
  const opened = openBoardLayout(saveBoardLayout(board));
  expect(readBoardComponent(opened, first.id)).toEqual({ ...first, kind: "sample" });
  expect(readBoardComponent(opened, second.id)).toEqual({ ...second, kind: "sample" });
  delete opened.samples["sample:second"];
  const restored = openBoardLayout(saveBoardLayout(opened));
  expect(restored.samples).toEqual({ [first.id]: first });
  expect(restored.content.Badge).toEqual({ x: 20, y: 30 });
});

test("rejects unsupported sample components and collisions with saved drawing IDs", () => {
  const layout = emptyLayout();
  const id = "sample:duplicate";
  layout.samples[id] = { id, component: "Controls", position: { x: 8, y: 9 } };
  expect(() => openBoardLayout(saveBoardLayout(layout))).toThrow("Unsupported sample component");
  layout.samples[id] = { ...layout.samples[id], component: "Star" };
  layout.drawings = [{ version: 1, ops: [], groups: [{ id }] }];
  expect(() => openBoardLayout(saveBoardLayout(layout))).toThrow("Drawing and sample share ID");
});

test("saves two D3 charts under separate authored IDs and placements", () => {
  const layout = emptyLayout();
  const first = { id: "sample:visits-a", component: "D3 chart", position: { x: 30, y: -40 } };
  const second = { ...first, id: "sample:visits-b", position: { x: 780, y: 260 } };
  expect(addBoardSample(layout, first)).toBe(first.id);
  expect(addBoardSample(layout, second)).toBe(second.id);
  expect(openBoardLayout(saveBoardLayout(layout)).samples).toEqual({
    [first.id]: first,
    [second.id]: second,
  });
});

test("unknown Morph IDs leave the board exportable", () => {
  const layout = emptyLayout();
  const original = saveBoardLayout(layout);
  for (const id of ["toString", "widget:missing"]) {
    expect(() => {
      writeMorphBlend(layout, 0.5, id);
    }).toThrow(`no Morph widget with ID ${id}`);
    expect(saveBoardLayout(layout)).toBe(original);
  }
});

test("headless sample addition rejects duplicate and drawing IDs without editing the board", () => {
  const layout = emptyLayout();
  const sample = { id: "sample:badge", component: "Badge", position: { x: 40, y: 80 } };
  expect(addBoardSample(layout, sample)).toBe(sample.id);
  const original = saveBoardLayout(layout);
  expect(() => addBoardSample(layout, { ...sample, component: "Star" })).toThrow("already has");
  expect(saveBoardLayout(layout)).toBe(original);
  const other = emptyLayout();
  other.drawings = [{ version: 1, ops: [], groups: [{ id: sample.id }] }];
  expect(() => addBoardSample(other, sample)).toThrow("Drawing and sample share ID");
  expect(Object.keys(other.samples)).toEqual([]);
});

test("an authored HTML and 3D sample reopens as a component reference", () => {
  const layout = emptyLayout();
  const sample = { id: "sample:media", component: "HTML and 3D", position: { x: 120, y: 70 } };
  addBoardSample(layout, sample);
  const opened = openBoardLayout(saveBoardLayout(layout));
  expect(readBoardComponent(opened, sample.id)).toEqual({ ...sample, kind: "sample" });
  expect(opened.drawings).toBeNull();
});

test("opening a Playground World rejects multiple roots within one drawing entity", () => {
  const layout = emptyLayout();
  layout.drawings = [{ version: 1, groups: [{ id: "first" }, { id: "second" }], ops: [] }];
  const source = saveBoardLayout(layout);
  expect(() => openBoardLayout(source)).toThrow("one named root group");
});

test("opening a Playground World rejects a drawing ID that resolves to another drawing's child", () => {
  const layout = emptyLayout();
  layout.drawings = [
    { version: 1, groups: [{ id: "a" }, { id: "part", parent: "a" }], ops: [] },
    { version: 1, groups: [{ id: "a/part" }], ops: [] },
  ];
  expect(() => openBoardLayout(saveBoardLayout(layout))).toThrow("share scene ID a/part");
});

test("wrapped text settings round-trip on the sample and reject invalid edits", () => {
  const layout = emptyLayout();
  layout.content["Text around shapes"] = { x: 50, y: 60 };
  const settings = { margin: 16.5, fontSize: 18 };
  writeTextFlow(layout, settings);
  expect(() => writeTextFlow(layout, { margin: 25, fontSize: 18 })).toThrow("margin");
  expect(() => writeTextFlow(layout, { margin: 16, fontSize: 18.5 })).toThrow("font size");
  const reopened = openBoardLayout(saveBoardLayout(layout));
  expect(reopened.textFlow).toEqual(settings);
  expect(readBoardComponent(reopened, "content:Text%20around%20shapes")).toMatchObject(settings);
});

test("independent circle text survives reopening and validates before authoring", () => {
  const layout = emptyLayout();
  const first = {
    id: "sample:north",
    component: "Text in a circle",
    position: { x: 4, y: 10 },
    text: "North",
  };
  const second = { ...first, id: "sample:south", text: "South" };
  addBoardSample(layout, first);
  addBoardSample(layout, second);
  const source = saveBoardLayout(layout);
  expect(openBoardLayout(source).samples).toEqual({ [first.id]: first, [second.id]: second });
  const extra = { ...first, id: "sample:extra" };
  expect(() => addBoardSample(layout, { ...extra, text: " " })).toThrow("Sample text");
  expect(() => addBoardSample(layout, { ...extra, text: "x".repeat(241) })).toThrow("Sample text");
  expect(() => addBoardSample(layout, { ...extra, component: "Badge" })).toThrow(
    "does not accept text",
  );
  expect(saveBoardLayout(layout)).toBe(source);
});
