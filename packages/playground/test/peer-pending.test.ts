import { expect, test } from "bun:test";
import type { Frame } from "@canvas-ir/motion";
import { PendingFrames } from "../src/motion/peer-pending";

const pinhole = { focalX: 1, aspect: 1 };

const posed = (t: number): Frame => ({ t, hands: [], pose: { image: [], world: [] } });

test("a frame is let out only once the other camera's views have reached its moment", () => {
  const pending = new PendingFrames();
  for (const at of [0, 30, 60, 90]) {
    pending.add({ frame: posed(at), pinhole, at });
  }
  expect(pending.settled(-10)).toBeNull();
  expect(pending.settled(65)?.at).toBe(60);
  expect(pending.settled(65)).toBeNull();
  expect(pending.settled(100)?.at).toBe(90);
});

test("frames with nobody in them aren't held", () => {
  const pending = new PendingFrames();
  pending.add({ frame: { t: 0, hands: [] }, pinhole, at: 0 });
  expect(pending.settled(10)).toBeNull();
});
