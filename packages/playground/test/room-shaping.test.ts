import { expect, test } from "bun:test";
import { ChangeBuilder } from "ml-collab-codec";
import type { Table } from "ml-collab-codec";
import { applyWorldChanges, openWorldSource, projectWorld } from "@canvas-ir/world-document";
import { roomOf } from "@canvas-ir/world-example/room";
import { addPiece, recolor, remove, turn, yawOf } from "../src/world/room-shaping";

function blank(): Table {
  const opened = openWorldSource(
    '<world id="w" version="3" space="3d"><entity id="stage" kind="table" position.x="0" position.y="0" /></world>',
  );
  if (!opened.ok) {
    throw new Error("Expected a World");
  }
  return opened.value;
}

function world(table: Table) {
  const projected = projectWorld(table);
  if (!projected.ok) {
    throw new Error("Expected a World");
  }
  return projected.value;
}

function apply(table: Table, write: (builder: ChangeBuilder) => void): Table {
  const builder = new ChangeBuilder(table, { replica: "t", seq: 1 });
  write(builder);
  return applyWorldChanges(table, builder.changes);
}

test("pieces added to a plain World pin their components and make it a room", () => {
  let table = blank();
  const box = addPiece(world(table), "box", { x: 0, y: 0.5, z: 0 });
  table = apply(table, box.write);
  const lamp = addPiece(world(table), "lamp", { x: 0, y: 2.5, z: 0 });
  table = apply(table, lamp.write);
  const second = addPiece(world(table), "box", { x: 1, y: 0.5, z: 0 });
  table = apply(table, second.write);
  expect([box.id, lamp.id, second.id]).toEqual(["box-1", "lamp-1", "box-2"]);
  const room = roomOf(world(table));
  expect(room.meshes.map(({ entity }) => entity.id)).toEqual(["box-1", "box-2"]);
  expect(room.lights.map(({ entity }) => entity.id)).toEqual(["lamp-1"]);
  expect([...world(table).components.keys()]).toEqual(["pin:mesh", "pin:light"]);
});

test("a piece turns about the vertical, takes a color and goes away", () => {
  let table = blank();
  const box = addPiece(world(table), "box", { x: 0, y: 0.5, z: 0 });
  table = apply(table, box.write);
  table = apply(table, turn(box.id, 30));
  expect(yawOf(world(table).entities.get(box.id)?.rotation)).toBe(30);
  table = apply(table, turn(box.id, -135));
  expect(yawOf(world(table).entities.get(box.id)?.rotation)).toBe(-135);
  table = apply(table, recolor(world(table), box.id, "#ff0000"));
  expect(world(table).entities.get(box.id)?.parameters?.color).toBe("#ff0000");
  table = apply(table, remove(box.id));
  expect(world(table).entities.has(box.id)).toBe(false);
});
