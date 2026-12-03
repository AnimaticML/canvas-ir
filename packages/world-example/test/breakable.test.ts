import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { BreakableBoard } from "../src/breakable";

const source = await Bun.file(new URL("../fixtures/breakable.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

function run(speed: number, document = source) {
  const board = BreakableBoard.open(document, wasm);
  try {
    for (let tick = 0; tick < 150; tick += 1) {
      board.step(speed);
    }
    return board.read();
  } finally {
    board.dispose();
  }
}

test("an impact must cross the authored threshold before the passage opens", () => {
  const gentle = run(1.8);
  const strong = run(6);
  expect(gentle.wall).toMatchObject({ id: "clay-screen", state: "intact" });
  expect(gentle.wall.peakImpulse).toBeGreaterThan(0);
  expect(gentle.wall.peakImpulse).toBeLessThan(gentle.wall.threshold);
  expect(gentle.tile.position.z).toBeLessThan(-0.3);
  expect(strong.wall).toMatchObject({ id: gentle.wall.id, state: "broken" });
  expect(strong.wall.peakImpulse).toBeGreaterThanOrEqual(strong.wall.threshold);
  expect(strong.wall.segments).toHaveLength(2);
  expect(strong.tile.position.z).toBeGreaterThan(1.9);
  expect(gentle.wall.segments).toHaveLength(3);
});

test("the threshold comes from the authored document, and reopening resets runtime damage", () => {
  const reinforced = source.replace('"threshold":2.2', '"threshold":10');
  expect(run(6, reinforced).wall.state).toBe("intact");
  expect(run(6).wall.state).toBe("broken");
  const reset = BreakableBoard.open(source, wasm);
  try {
    expect(reset.read()).toMatchObject({
      tile: { id: "sled", position: { z: -2.4 } },
      wall: { id: "clay-screen", state: "intact", peakImpulse: 0 },
    });
    expect(reset.read().wall.segments).toHaveLength(3);
  } finally {
    reset.dispose();
  }
});
