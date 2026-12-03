import { expect, test } from "bun:test";
import { offsetBetween } from "../src/take";
import { loadTake, saveTake } from "../src/take-save";
import type { Take } from "../src/take";

const take = (sync?: Take["sync"]): Take => ({
  version: 1,
  name: "t",
  setup: "desk",
  camera: { width: 640, height: 480, facing: "unknown" },
  created: "2026-11-29T00:00:00.000Z",
  frames: [],
  ...(sync ? { sync } : {}),
});

test("take: two cameras in one room line up by the server's clock at each take's start", () => {
  const left = take({ room: "studio", peer: "Left", start: 10_000, accuracy: 4 });
  const right = take({ room: "studio", peer: "Right", start: 10_250, accuracy: 6 });
  // Right started 250 ms later, so its t = 0 is left's t = 250.
  expect(offsetBetween(left, right)).toBe(250);
  expect(offsetBetween(right, left)).toBe(-250);
  expect(offsetBetween(left, take({ room: "other", peer: "X", start: 0, accuracy: 1 }))).toBeNull();
  expect(offsetBetween(left, take())).toBeNull();
});

test("take: the sync is kept when saved and loaded", () => {
  const sync = { room: "studio", peer: "Left", start: 10_000, accuracy: 4 };
  expect(loadTake(saveTake(take(sync))).sync).toEqual(sync);
});

test("take: the objects seen are kept when saved and loaded", () => {
  const cup = {
    name: "cup",
    score: 0.81,
    box: { x: 0.27656, y: 0.09167, width: 0.4125, height: 0.64375 },
  };
  const take: Take = {
    version: 1,
    name: "objects",
    setup: "desk",
    camera: { width: 640, height: 480, facing: "user" },
    created: "2026-01-01T00:00:00.000Z",
    notes: "",
    frames: [
      { t: 0, hands: [], objects: [cup] },
      { t: 33, hands: [] },
    ],
  };
  const back = loadTake(saveTake(take));
  expect(back.frames[0]?.objects).toEqual([cup]);
  expect(back.frames[1]?.objects).toBeUndefined();
});
