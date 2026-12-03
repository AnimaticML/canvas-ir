import { expect, test } from "bun:test";
import { boneDifference } from "../src/compare";
import { P } from "../src/landmarks";
import { SCRIPTS } from "../src/scripts";
import { solveTake } from "../src/solve";
import { synthesize } from "../src/synthetic";
import type { Take } from "../src/take";
import { nth } from "../src/nth";
import { add, axisAngle, lerp, rotate, sub, v } from "../src/vec";

/** The take with the tracker leaning everything above the hips by `degrees` about them, toward or away from the camera. */
const leaned = (take: Take, degrees: number): Take => {
  const turn = axisAngle(v(1, 0, 0), (degrees * Math.PI) / 180);
  return {
    ...take,
    frames: take.frames.map((frame) => {
      const world = frame.pose?.world;
      if (!frame.pose || !world) {
        return frame;
      }
      const hips = lerp(nth(world, P.leftHip), nth(world, P.rightHip), 0.5);
      const moved = world.map((point, i) =>
        i < P.leftHip ? { ...point, ...add(hips, rotate(turn, sub(point, hips))) } : point,
      );
      return { ...frame, pose: { ...frame.pose, world: moved } };
    }),
  };
};

/** How far the solved spine is from the true one, on average, in degrees. */
const spineOff = (
  bodies: Parameters<typeof boneDifference>[0],
  truth: Parameters<typeof boneDifference>[1],
) => boneDifference(bodies, truth).spine.mean;

test("balance: a torso the tracker leans is turned back over the feet", () => {
  const { take, truth } = synthesize(nth(SCRIPTS, 0));
  // The scripted body stands with its weight over its ankles, a little behind where the balance looks for it, so a lean
  // toward the camera is caught later than one away from it.
  for (const [degrees, share] of [
    [-15, 0.4],
    [25, 0.75],
  ] as const) {
    const seen = leaned(take, degrees);
    const [loose, balanced] = [solveTake(seen), solveTake(seen, { balance: true })];
    expect(spineOff(balanced, truth)).toBeLessThan(share * spineOff(loose, truth));
  }
});

test("balance: a body standing upright is left as it is", () => {
  const { take, truth } = synthesize(nth(SCRIPTS, 0));
  const [loose, balanced] = [solveTake(take), solveTake(take, { balance: true })];
  expect(Math.abs(spineOff(balanced, truth) - spineOff(loose, truth))).toBeLessThan(0.2);
});
