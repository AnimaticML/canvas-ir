import { expect, test } from "bun:test";
import { ChangeBuilder } from "ml-collab-codec";
import type { Table } from "ml-collab-codec";
import {
  applyWorldChanges,
  mountsOf,
  moveItem,
  openWorldSource,
  placedNodes,
  projectWorld,
  releaseItem,
  worldToSource,
} from "../src/index";
import type { ElementEdit, ElementNode, Mount, MountedElement } from "../src/index";

// A room with a table, and on it a stage that mounts another document: a score whose items are a piano and a sheet.
const room = `<world id="r" version="3" space="3d" units="m" y="up"><component id="pin:stage" name="example.stage" declaration="1.0.0" implementation="1.0.0" /><document id="song" format="example.score" format-version="1" target="score-1" /><entity id="stage" kind="stage" component="pin:stage" document="song"><script type="application/json">{"position":{"x":0,"y":0.9,"z":0},"parameters":{"view":"stage"}}</script></entity></world>`;

/** A stand-in for another format's element: it keeps its items' places in its own document. */
function stageElement(): MountedElement & { readonly edits: ElementEdit[] } {
  const edits: ElementEdit[] = [];
  const items: ElementNode[] = [
    {
      id: "piano",
      position: { x: -0.5, y: 0, z: 0 },
      extent: { x: 0.3, y: 0.2, z: 0.2 },
      move: "free",
    },
    {
      id: "sheet",
      position: { x: 0.5, y: 0, z: 0 },
      extent: { x: 0.2, y: 0.2, z: 0 },
      move: "within",
    },
  ];
  return {
    edits,
    space: () => ({ x: 1, y: 0.5, z: 0.5 }),
    nodes: () => items,
    edit(edit) {
      edits.push(edit);
      return { ok: true };
    },
    dispose() {},
  };
}

function opened(): Table {
  const result = openWorldSource(room);
  if (!result.ok) {
    throw new Error("Expected a World");
  }
  return result.value;
}

function mountIn(table: Table): Mount {
  const world = projectWorld(table);
  const mount = world.ok ? mountsOf(world.value).get("stage") : undefined;
  if (!mount) {
    throw new Error("Expected the stage mount");
  }
  return mount;
}

function edit(table: Table, write: (builder: ChangeBuilder) => void): Table {
  const builder = new ChangeBuilder(table, { replica: "a", seq: 1 });
  write(builder);
  return applyWorldChanges(table, builder.changes);
}

function node(element: MountedElement, id: string): ElementNode {
  const found = element.nodes().find((item) => item.id === id);
  if (!found) {
    throw new Error(`Expected ${id}`);
  }
  return found;
}

test("a mount names the element it pins and the document it shows", () => {
  const mount = mountIn(opened());
  expect(mount.element.name).toBe("example.stage");
  expect(mount.ref).toMatchObject({ format: "example.score", target: "score-1" });
  expect(mount.placements.size).toBe(0);
});

test("a move inside the space goes to the mounted document, not the World", () => {
  const table = opened();
  const element = stageElement();
  const builder = new ChangeBuilder(table, { replica: "a", seq: 1 });
  const to = { position: { x: 0.2, y: 0, z: 0.1 } };
  const outcome = moveItem(
    builder,
    { mount: mountIn(table), element },
    { node: node(element, "piano"), to },
  );
  expect(outcome).toEqual({ ok: true });
  expect(element.edits).toEqual([{ type: "move", node: "piano", to }]);
  expect(builder.changes).toHaveLength(0);
});

test("an item carried out of its space is placed by the World, saved, and put back on release", () => {
  const element = stageElement();
  const to = { position: { x: 2.5, y: -0.9, z: 1 } };
  const placed = edit(opened(), (builder) => {
    moveItem(builder, { mount: mountIn(opened()), element }, { node: node(element, "piano"), to });
  });
  expect(element.edits).toHaveLength(0);
  const reopened = openWorldSource(worldToSource(placed));
  if (!reopened.ok) {
    throw new Error("Expected the World to reopen");
  }
  const mount = mountIn(reopened.value);
  expect(mount.placements.get("piano")?.position).toEqual(to.position);
  expect(placedNodes(element.nodes(), mount.placements)[0]?.position).toEqual(to.position);
  const released = edit(reopened.value, (builder) => {
    releaseItem(builder, mount, "piano");
  });
  expect(mountIn(released).placements.size).toBe(0);
});

test("an item that must stay inside, or does not move, is refused and nothing is written", () => {
  const table = opened();
  const element = stageElement();
  const builder = new ChangeBuilder(table, { replica: "a", seq: 1 });
  const out = { position: { x: 3, y: 0, z: 0 } };
  const sheet = node(element, "sheet");
  expect(moveItem(builder, { mount: mountIn(table), element }, { node: sheet, to: out }).ok).toBe(
    false,
  );
  const fixed = { ...sheet, move: "fixed" as const };
  const inside = { position: { x: 0, y: 0, z: 0 } };
  expect(
    moveItem(builder, { mount: mountIn(table), element }, { node: fixed, to: inside }).ok,
  ).toBe(false);
  expect(builder.changes).toHaveLength(0);
  expect(element.edits).toHaveLength(0);
});
