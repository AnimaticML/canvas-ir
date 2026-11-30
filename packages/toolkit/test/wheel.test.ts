import { expect, test } from "bun:test";
import { classifyWheel, WheelGesture } from "../src";

const vertical = (deltaY: number) => ({ deltaX: 0, deltaY });

test("fine vertical pans cannot train the mouse notch", () => {
  expect(classifyWheel([vertical(2)])).toBe("trackpad");
  expect(classifyWheel([2, 4, 6].map(vertical))).toBe("trackpad");
  expect(classifyWheel([80, 120, 160].map(vertical))).toBe("trackpad");
  const gesture = new WheelGesture();
  const samples = [
    [0, 2],
    [12, 4],
    [24, 6],
    [150, 8],
    [162, 120],
  ] as const;
  expect(
    samples.map(([timeStamp, deltaY]) =>
      gesture.push({ ...vertical(deltaY), timeStamp, ctrlKey: false }),
    ),
  ).toEqual(["pan", "pan", "pan", "pan", "pan"]);
});

test("small deltas switch to pan after a learned mouse notch, and Ctrl still zooms", () => {
  const gesture = new WheelGesture();
  const push = (timeStamp: number, deltaY: number, ctrlKey = false) =>
    gesture.push({ ...vertical(deltaY), timeStamp, ctrlKey });

  expect([push(0, 70), push(10, 140), push(20, -70)]).toEqual(["pan", "pan", "pan"]);
  expect(push(130, 70)).toBe("zoom");
  expect(push(140, -4)).toBe("pan");
  expect(push(150, 70)).toBe("pan");
  expect(push(160, 2, true)).toBe("zoom");
  expect(push(270, -140)).toBe("zoom");
});

test("fine motion disqualifies a burst even after the notch sample buffer fills", () => {
  const gesture = new WheelGesture();
  for (let i = 0; i < 12; i += 1) {
    gesture.push({ ...vertical(120), timeStamp: i * 5, ctrlKey: false });
  }
  gesture.push({ ...vertical(8), timeStamp: 60, ctrlKey: false });
  expect(gesture.push({ ...vertical(120), timeStamp: 200, ctrlKey: false })).toBe("pan");
});
