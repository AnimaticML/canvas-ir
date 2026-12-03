// Each hand put where it is held on a surface (contact.ts) by turning its arm, as each planted foot is by its leg
// (leg-reach.ts): the upper arm and forearm of the person's lengths, the elbow bent the way it was, the hand kept
// pointing as it did. Only small corrections are made.
import type { Across, Directions } from "./bone-directions";
import { forwardJoints } from "./bone-directions";
import { bentFor } from "./leg-reach";
import { boneLength } from "./skeleton";
import type { Joints, Proportions } from "./skeleton";
import { distance, normalize, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** The furthest an arm is turned to reach its hand's place, in meters. */
const FURTHEST = 0.15;

/** An arm about straight bends its elbow this way: down and back, in body space. */
const ELBOW_WAY = v(0, -0.5, -1);

/** The joints with each held wrist at its place from the hips, its arm turned to reach it; as they were otherwise. */
export const reachHands = (
  body: { dirs: Directions; proportions: Proportions; across: Across },
  joints: Joints,
  reach: Partial<Record<"left" | "right", Vec3>>,
): Joints => {
  let turned = false;
  for (const side of ["left", "right"] as const) {
    const target = reach[side];
    if (!target || distance(target, joints[`${side}Wrist`]) > FURTHEST) {
      continue;
    }
    const [upper, lower] = [`${side}UpperArm`, `${side}Forearm`] as const;
    const arm = {
      thigh: boneLength(body.proportions, upper),
      shin: boneLength(body.proportions, lower),
      target,
    };
    const shoulder = joints[`${side}Shoulder`];
    const elbow = bentFor(shoulder, { knee: joints[`${side}Elbow`], ahead: ELBOW_WAY }, arm);
    body.dirs[upper] = { ...body.dirs[upper], dir: normalize(sub(elbow, shoulder)) };
    body.dirs[lower] = { ...body.dirs[lower], dir: normalize(sub(target, elbow)) };
    turned = true;
  }
  return turned ? forwardJoints(body.dirs, body.proportions, body.across) : joints;
};
