import { expect, test } from "bun:test";
import fixture from "../fixtures/room.world" with { type: "text" };
import { BOARD_DOCUMENT, readRoom, roomSource } from "../src/room-scene";
import type { TabletRecord } from "../src/room-scene";

const paint: TabletRecord = {
  window: "windows:paint",
  at: { x: 0.4, y: 0.75, z: -0.2 },
  yaw: 0.6,
  width: 0.9,
  height: 0.6,
};

test("the room's lights and stand are World elements, and the stand is physical", () => {
  const { room, bodies, tablets } = readRoom(roomSource());
  expect(room.lights.map(({ entity, value }) => [entity.id, value.type]).sort()).toEqual([
    ["sky", "ambient"],
    ["sun", "directional"],
  ]);
  expect(room.lights.find(({ entity }) => entity.id === "sun")?.value.shadows).toBe(true);
  expect(room.meshes.map(({ entity }) => entity.id).sort()).toEqual(["stand/back", "stand/pole"]);
  expect([...bodies.keys()].sort()).toEqual(["stand/back", "stand/pole"]);
  expect(tablets).toEqual([]);
});

test("a lifted window is saved as a surface that references the board", () => {
  const source = roomSource([paint]);
  expect(source).toContain(
    `<document id="board" format="canvas-ir.world" target="${BOARD_DOCUMENT.target}"`,
  );
  expect(source).toContain(
    'id="tablet:windows:paint" kind="surface" component="pin:surface" document="board"',
  );
  const [reopened] = readRoom(source).tablets;
  expect(reopened?.window).toBe(paint.window);
  expect(reopened?.at).toEqual(paint.at);
  expect(reopened?.yaw).toBeCloseTo(paint.yaw);
  expect(fixture.trim()).toBe(source);
});

test("a tablet must show a window of the board", () => {
  const source = roomSource([paint]);
  expect(() =>
    readRoom(source.replace(`target="${BOARD_DOCUMENT.target}"`, 'target="elsewhere"')),
  ).toThrow("Tablet tablet:windows:paint must show a window of the board");
  expect(() => readRoom(source.replace(',"window":"windows:paint"', ""))).toThrow(
    "must show a window of the board",
  );
  expect(() =>
    readRoom(source.replace('profile="canvas-ir.room@1"', 'profile="canvas-ir.board@2"')),
  ).toThrow("Expected a canvas-ir.room@1 room");
});
