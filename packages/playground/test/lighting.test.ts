import { expect, test } from "bun:test";
import source from "../src/lighting/lighting.world" with { type: "text" };
import { LightingBoard } from "../src/lighting/model";

test("reopening the lighting board keeps the bake reference and edited lamp position", () => {
  const board = new LightingBoard(source);
  board.moveLamp(2);
  board.movePiece(1);
  const reopened = new LightingBoard(board.source());
  expect(reopened.floor).toEqual(board.floor);
  expect(reopened.piece).toEqual({ x: 1, y: 0.72, z: 0 });
  expect(reopened.lamp).toEqual({ x: 2, y: 2.4, z: -1.6 });
  expect(reopened.texture).toBe("./lighting-floor.png");
});

test("the lighting board rejects an unrecognized bake reference", () => {
  expect(() => new LightingBoard(source.replace("lighting-floor.png", "other.png"))).toThrow(
    "The baked floor must refer to the bundled lighting texture",
  );
});
