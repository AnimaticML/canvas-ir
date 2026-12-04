import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { resolveFixtureWork, spatialDesk } from "../src/world/spatial-desk";
import { workPlacement } from "../src/world/work-placement";

const fixture = () =>
  spatialDesk({
    measureText: (text) => ({
      width: text.length * 17,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: text.length * 17,
      actualBoundingBoxAscent: 27,
      actualBoundingBoxDescent: 6,
      fontBoundingBoxAscent: 27,
      fontBoundingBoxDescent: 6,
    }),
  });

test("spatial desk placements round-trip independently of their work's target and metadata", () => {
  const board = fixture();
  const original = board.works["work:ride"];
  const reference = board.works["work:ride-reference"];
  assert(original && reference);
  const moved = workPlacement(original.id, { x: 375, y: 178 }, original.target);
  board.works[moved.id] = moved;
  const source = saveBoardLayout(board);
  const reopened = openBoardLayout(source);
  expect(reopened.works[moved.id]).toEqual(moved);
  expect(reopened.works[reference.id]).toEqual(reference);
  expect(resolveFixtureWork(moved.target)?.href).toBe("./game.html");
  expect(moved.target).toBe(reference.target);
  expect(source).not.toContain("./game.html");
  expect(source).not.toContain("Pelican Ride");
  expect(reopened.drawings).toHaveLength(2);
});

test("unknown targets keep their placement and expose no fixture work", () => {
  const board = fixture();
  const card = workPlacement("work:missing", { x: 9, y: 27 }, "missing");
  board.works[card.id] = card;
  expect(openBoardLayout(saveBoardLayout(board)).works[card.id]).toEqual(card);
  expect(resolveFixtureWork(card.target)).toBeUndefined();
});
