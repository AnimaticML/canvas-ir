import { expect, test } from "bun:test";
import type { Body } from "../src/body";
import { SCRIPTS } from "../src/scripts";
import { solveTake } from "../src/solve";
import { synthesize } from "../src/synthetic";
import type { Truth } from "../src/synth-truth";
import { add, distance } from "../src/vec";
import type { Vec3 } from "../src/vec";

/** Where an ankle is, in the camera's space. */
const ankleAt = (body: Body, root: Vec3, ankle: "leftAnkle" | "rightAnkle"): Vec3 =>
  add(root, body.joints[ankle].p);

/** How far, on average, a solved ankle moves from frame to frame where the real one stays put, in meters. */
const slideOf = (bodies: readonly Body[], truth: readonly Truth[]): number => {
  const moves = bodies.slice(1).flatMap((body, i) => {
    const [before, real, realBefore] = [bodies[i], truth[i + 1], truth[i]];
    const [root, rootBefore] = [body.root, before?.root];
    if (!root || !before || !rootBefore || !real || !realBefore) {
      return [];
    }
    const still = (ankle: "leftAnkle" | "rightAnkle") =>
      distance(add(real.root, real.joints[ankle]), add(realBefore.root, realBefore.joints[ankle])) <
      0.002;
    return (["leftAnkle", "rightAnkle"] as const)
      .filter(still)
      .map((ankle) => distance(ankleAt(body, root, ankle), ankleAt(before, rootBefore, ankle)));
  });
  return moves.reduce((sum, each) => sum + each, 0) / Math.max(1, moves.length);
};

const rootOff = (bodies: readonly Body[], truth: readonly Truth[]): number => {
  const off = bodies.flatMap((body, i) => {
    const real = truth[i];
    return body.root && real ? [distance(body.root, real.root)] : [];
  });
  return off.reduce((sum, each) => sum + each, 0) / Math.max(1, off.length);
};

test("feet: a planted foot slides less, and the body stays where it stood", () => {
  for (const name of ["Wave", "Out of frame"]) {
    const script = SCRIPTS.find((each) => each.name === name);
    if (!script) {
      throw new Error(`no script ${name}`);
    }
    const { take, truth } = synthesize(script, { setup: "phone-stand" });
    const [loose, locked] = [solveTake(take, { lockFeet: false }), solveTake(take)];
    expect(slideOf(locked, truth)).toBeLessThan(0.3 * slideOf(loose, truth));
    expect(rootOff(locked, truth)).toBeLessThan(rootOff(loose, truth) + 0.005);
  }
});
