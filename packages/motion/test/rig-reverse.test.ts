import { expect, test } from "bun:test";
import { apply } from "../src/linalg";
import { reversedRig } from "../src/rig-reverse";
import type { CameraRig } from "../src/two-view-match";
import { add, distance, v } from "../src/vec";

const RIG: CameraRig = {
  pair: {
    rotation: [
      [0.6, 0, 0.8],
      [0, 1, 0],
      [-0.8, 0, 0.6],
    ],
    translation: v(-1.2, 0.1, 0.6),
  },
  baseline: Math.hypot(1.2, 0.1, 0.6),
  inliers: 0.9,
  focal: { a: 1.05, b: 0.95 },
  stretch: 0.03,
};

test("the reversed rig takes the other camera's points back to this one's, its focal lengths swapped", () => {
  const point = v(0.3, -0.2, 2.5);
  const inB = add(apply(RIG.pair.rotation, point), RIG.pair.translation);
  const back = reversedRig(RIG);
  expect(distance(add(apply(back.pair.rotation, inB), back.pair.translation), point)).toBeLessThan(
    1e-9,
  );
  expect(back.focal).toEqual({ a: 0.95, b: 1.05 });
  expect(reversedRig(back).pair.translation.x).toBeCloseTo(-1.2, 9);
});
