import { expect, test } from "bun:test";
import { openWorldSource, projectWorld, worldToSource } from "@canvas-ir/world-document";

function world(source: string) {
  const table = openWorldSource(source);
  const projected = table.ok ? projectWorld(table.value) : table;
  if (!projected.ok) {
    throw new Error(projected.diagnostics.map(({ message }) => message).join("\n"));
  }
  return projected.value;
}

test("a 2D child is placed and turned in its parent's turned frame", () => {
  const board = world(`<world id="w" version="3" space="2d">
    <entity id="arm" kind="arm" position.x="10" position.y="0" rotation.angle="${String(Math.PI / 2)}">
      <entity id="hand" kind="hand" position.x="5" position.y="0" rotation.angle="0.25" />
    </entity>
  </world>`);
  const hand = board.entities.get("hand");
  expect(hand?.worldPosition.x).toBeCloseTo(10, 9);
  expect(hand?.worldPosition.y).toBeCloseTo(5, 9);
  expect(hand?.rotation).toEqual({ angle: 0.25 });
  expect(hand?.worldRotation).toEqual({ angle: Math.PI / 2 + 0.25 });
});

test("a 3D rotation is a quaternion and turns its children", () => {
  const half = Math.SQRT1_2;
  const room = world(`<world id="w" version="3" space="3d">
    <entity id="ramp" kind="ramp" position.x="1" position.y="0" position.z="0"
      rotation.x="0" rotation.y="${String(half)}" rotation.z="0" rotation.w="${String(half)}">
      <entity id="ball" kind="ball" position.x="0" position.y="0" position.z="2" />
    </entity>
  </world>`);
  // A quarter turn about y takes +z to +x.
  const ball = room.entities.get("ball")?.worldPosition;
  expect(ball?.x).toBeCloseTo(3, 9);
  expect(ball?.z).toBeCloseTo(0, 9);
  expect(room.entities.get("ball")?.worldRotation).toEqual({ x: 0, y: half, z: 0, w: half });
});

test("a rotation of the wrong shape is diagnosed, and older versions still open", () => {
  const angleIn3d = openWorldSource(
    '<world id="w" version="3" space="3d"><entity id="e" kind="k" position.x="0" position.y="0" rotation.angle="1" /></world>',
  );
  expect(angleIn3d.ok).toBe(false);
  expect(angleIn3d.diagnostics[0]?.message).toContain("A 3D rotation is a quaternion");
  const older = openWorldSource(
    '<world id="w" version="2" space="2d"><entity id="e" kind="k" position.x="1" position.y="2" /></world>',
  );
  expect(older.ok && worldToSource(older.value)).toContain('version="3"');
});
