// Each planted foot put where it is held (foot-lock.ts) by turning its leg: the thigh and shin of the person's lengths,
// the knee bent the way it was, toward the ankle's place. Only small corrections are made; a foot held far from where
// the leg puts it is left to the leak to bring back.
import type { Across, Directions } from "./bone-directions";
import { forwardJoints } from "./bone-directions";
import { boneLength } from "./skeleton";
import type { Joints, Proportions } from "./skeleton";
import { add, distance, dot, length, normalize, scale, sub } from "./vec";
import type { Vec3 } from "./vec";

/** The furthest a leg is turned to reach its foot's place, in meters. */
const FURTHEST = 0.12;

/** Bent less than this, in meters off the line from hip to ankle, a knee is taken to bend the way its foot points. */
const STRAIGHT = 0.02;

/** The part of `vec` across `along`. */
const across = (vec: Vec3, along: Vec3): Vec3 => sub(vec, scale(along, dot(vec, along)));

/**
 * Where the middle joint of a limb goes (a knee, an elbow) with its end at `target`: in the plane it bent in, or, with
 * the limb about straight, toward `ahead`, the way that joint bends (a knee toward where the foot points).
 */
export const bentFor = (
  hip: Vec3,
  leg: { knee: Vec3; ahead: Vec3 },
  legs: { thigh: number; shin: number; target: Vec3 },
): Vec3 => {
  const toward = sub(legs.target, hip);
  const reach = Math.min(
    legs.thigh + legs.shin - 1e-4,
    Math.max(Math.abs(legs.thigh - legs.shin) + 1e-4, length(toward)),
  );
  const along = normalize(toward);
  const bent = across(sub(leg.knee, hip), along);
  const pointed = across(leg.ahead, along);
  const out = normalize(length(bent) > STRAIGHT || !(length(pointed) > 0) ? bent : pointed);
  const ahead = (legs.thigh ** 2 - legs.shin ** 2 + reach ** 2) / (2 * reach);
  const side = Math.sqrt(Math.max(0, legs.thigh ** 2 - ahead ** 2));
  return add(hip, add(scale(along, ahead), scale(out, side)));
};

/** The joints with each held ankle at its place from the hips, its leg turned to reach it; as they were otherwise. */
export const reachFeet = (
  body: { dirs: Directions; proportions: Proportions; across: Across },
  joints: Joints,
  reach: Partial<Record<"left" | "right", Vec3>>,
): Joints => {
  let turned = false;
  for (const side of ["left", "right"] as const) {
    const target = reach[side];
    if (!target || distance(target, joints[`${side}Ankle`]) > FURTHEST) {
      continue;
    }
    const [thigh, shin] = [`${side}Thigh`, `${side}Shin`] as const;
    const legs = {
      thigh: boneLength(body.proportions, thigh),
      shin: boneLength(body.proportions, shin),
      target,
    };
    const hip = joints[`${side}Hip`];
    const ahead = sub(joints[`${side}Toe`], joints[`${side}Ankle`]);
    const knee = bentFor(hip, { knee: joints[`${side}Knee`], ahead }, legs);
    body.dirs[thigh] = { ...body.dirs[thigh], dir: normalize(sub(knee, hip)) };
    body.dirs[shin] = { ...body.dirs[shin], dir: normalize(sub(target, knee)) };
    turned = true;
  }
  return turned ? forwardJoints(body.dirs, body.proportions, body.across) : joints;
};
