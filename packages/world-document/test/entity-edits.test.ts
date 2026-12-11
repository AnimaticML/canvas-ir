import { expect, test } from "bun:test";
import { ChangeBuilder } from "ml-collab-codec";
import type { Table } from "ml-collab-codec";
import {
  applyWorldChanges,
  insertEntity,
  openWorldSource,
  projectWorld,
  removeEntity,
  setEntityParameters,
  turnEntity,
  worldToSource,
} from "../src/index";

const room = `<world id="r" version="3" space="3d" units="m" y="up"><component id="pin:mesh" name="canvas-ir.mesh" declaration="1.0.0" implementation="1.0.0" /><entity id="crate" kind="mesh" component="pin:mesh"><script type="application/json">{"position":{"x":0,"y":0.5,"z":0},"parameters":{"shape":"box","color":"#888888"}}</script></entity></world>`;

function opened(): Table {
  const result = openWorldSource(room);
  if (!result.ok) {
    throw new Error("Expected a World");
  }
  return result.value;
}

function edit(table: Table, write: (builder: ChangeBuilder) => void): Table {
  const builder = new ChangeBuilder(table, { replica: "a", seq: 1 });
  write(builder);
  return applyWorldChanges(table, builder.changes);
}

function entities(table: Table) {
  const world = projectWorld(table);
  if (!world.ok) {
    throw new Error("Expected a World");
  }
  return world.value.entities;
}

test("an added entity is saved with its component, place and turn, and reopens the same", () => {
  const table = edit(opened(), (builder) => {
    insertEntity(builder, {
      id: "ball",
      kind: "mesh",
      component: "pin:mesh",
      position: { x: 1, y: 0.3, z: 2 },
      parameters: { shape: "sphere", radius: 0.3 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
    });
  });
  const ball = entities(table).get("ball");
  expect(ball?.position).toEqual({ x: 1, y: 0.3, z: 2 });
  expect(ball?.componentId).toBe("pin:mesh");
  const reopened = openWorldSource(worldToSource(table));
  expect(reopened.ok && entities(reopened.value).get("ball")?.position).toEqual({
    x: 1,
    y: 0.3,
    z: 2,
  });
});

test("an entity can be placed in another, turned, recolored and removed", () => {
  let table = edit(opened(), (builder) => {
    insertEntity(
      builder,
      { id: "crate/lid", kind: "mesh", position: { x: 0, y: 0.5, z: 0 } },
      "crate",
    );
  });
  expect(entities(table).get("crate/lid")?.parentId).toBe("crate");
  table = edit(table, (builder) => {
    turnEntity(builder, "crate", { x: 0, y: 0.7071, z: 0, w: 0.7071 });
    setEntityParameters(builder, "crate", { shape: "box", color: "#ff0000" });
  });
  expect(entities(table).get("crate")?.rotation).toEqual({ x: 0, y: 0.7071, z: 0, w: 0.7071 });
  expect(entities(table).get("crate")?.parameters).toEqual({ shape: "box", color: "#ff0000" });
  table = edit(table, (builder) => {
    removeEntity(builder, "crate");
  });
  expect([...entities(table).keys()]).toEqual([]);
});

function refusal(write: (builder: ChangeBuilder) => void): string {
  try {
    edit(opened(), write);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
}

test("adding an ID that is taken, or editing one that is not an entity, is refused", () => {
  const taken = refusal((builder) => {
    insertEntity(builder, { id: "crate", kind: "mesh", position: { x: 0, y: 0 } });
  });
  expect(taken).toContain("already in the World");
  const pin = refusal((builder) => {
    removeEntity(builder, "pin:mesh");
  });
  expect(pin).toContain("Expected an entity");
});
