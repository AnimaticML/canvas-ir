import { expect, test } from "bun:test";
import type { LiveEvent } from "@canvas-ir/motion";
import { liveLines, liveSummary } from "../src/motion/live-chart";

const state = (t: number, fit: number, rig: boolean): LiveEvent => ({
  t,
  kind: "state",
  fit,
  moments: 0,
  offset: 0,
  age: 40,
  ahead: 20,
  rig,
});

const LOG: LiveEvent[] = [
  state(0, 1, false),
  { t: 100, kind: "gap", ms: 300 },
  state(150, 0.8, true),
  { t: 200, kind: "dropped", why: "moved", fit: 0.4 },
];

test("the fit is charted only while there is a calibration, and the lag throughout", () => {
  const { fit, lag } = liveLines(LOG);
  expect(fit).toEqual([[150, 0.8]]);
  expect(lag).toEqual([
    [0, 60],
    [150, 60],
  ]);
});

test("the summary counts what happened", () => {
  expect(liveSummary(LOG)).toBe("0 taken, 1 redone, 0 turned down, 1 pauses");
});
