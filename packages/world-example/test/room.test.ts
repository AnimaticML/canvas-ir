import { expect, test } from "bun:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Scene } from "@babylonjs/core/scene";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import { roomOf } from "../src/room-components";
import { buildRoom } from "../src/room-babylon";

function entity(
  id: string,
  pin: string,
  { data, extra = "" }: { data: object; extra?: string },
): string {
  return `<entity id="${id}" kind="${pin}" component="pin:${pin}"${extra}><script type="application/json">${JSON.stringify(data)}</script></entity>`;
}

const half = Math.SQRT1_2;

const source = `<world id="room" version="3" space="3d" units="m" y="up">
<component id="pin:mesh" name="canvas-ir.mesh" declaration="1.0.0" />
<component id="pin:light" name="canvas-ir.light" declaration="1.0.0" />
<component id="pin:surface" name="canvas-ir.surface" declaration="1.0.0" />
<document id="board" format="canvas-ir.world" target="board" />
${entity("table", "mesh", { data: { position: { x: 0, y: 0.7, z: 0 }, rotation: { x: 0, y: half, z: 0, w: half }, parameters: { shape: "box", extent: { x: 2, y: 0.05, z: 1 }, color: "#d6a56b" } } })}
${entity("sun", "light", { data: { position: { x: 6, y: 14, z: -8 }, parameters: { type: "directional", color: "#ffffff", intensity: 0.75, direction: { x: -0.4, y: -1, z: 0.5 }, shadows: true } } })}
${entity("tablet", "surface", { data: { position: { x: 0, y: 1, z: 0 }, parameters: { width: 0.6, height: 0.4, window: "windows:paint" } }, extra: ' document="board"' })}
</world>`;

function world(text: string) {
  const table = openWorldSource(text);
  const snapshot = table.ok ? projectWorld(table.value) : table;
  if (!snapshot.ok) {
    throw new Error(snapshot.diagnostics.map(({ message }) => message).join("\n"));
  }
  return snapshot.value;
}

test("a room reads its meshes, lights and surfaces", () => {
  const room = roomOf(world(source));
  expect(room.meshes.map(({ value }) => value.shape)).toEqual(["box"]);
  expect(room.lights.map(({ value }) => value.type)).toEqual(["directional"]);
  expect(room.surfaces.map(({ entity, value }) => [entity.documentId, value.window])).toEqual([
    ["board", "windows:paint"],
  ]);
});

test("a part the room cannot read is refused with its reason", () => {
  expect(() => roomOf(world(source.replace('"extent":{"x":2', '"size":{"x":2')))).toThrow(
    "The room cannot read table",
  );
  expect(() => roomOf(world(source.replace(',"direction":{"x":-0.4,"y":-1,"z":0.5}', "")))).toThrow(
    "A directional needs direction",
  );
  expect(() => roomOf(world(source.replace(' document="board"', "")))).toThrow(
    "Surface tablet must reference a document",
  );
});

test("a room is built into Babylon meshes and lights, placed and turned", () => {
  const scene = new Scene(new NullEngine());
  const built = buildRoom(scene, roomOf(world(source)));
  const table = built.meshes.get("table");
  expect(table?.position.y).toBeCloseTo(0.7);
  expect(table?.rotationQuaternion?.y).toBeCloseTo(half);
  expect(built.lights.get("sun")).toBeInstanceOf(DirectionalLight);
  expect(built.shadows).toHaveLength(1);
  expect(built.shadows[0]?.getShadowMap()?.renderList).toContain(table);
  scene.dispose();
});
