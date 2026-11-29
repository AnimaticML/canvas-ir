// Depth from the image, and feet on the floor: refinements of the bones' directions once the body has been placed.
import { REST } from "./bone-frames";
import { forwardJoints, pointAt, sided } from "./bone-directions";
import type { Across, Directions, Memory, Sight } from "./bone-directions";
import { boneLength } from "./skeleton";
import type { BoneName, Joints, Proportions } from "./skeleton";
import { dot, mid, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";
import { nth } from "./nth";

/** What a frame's bones are refined in: their directions, which this changes, and what the solver remembers. */
export interface Refining {
  readonly dirs: Directions;
  readonly memory: Memory;
  readonly t: number;
  readonly proportions: Proportions;
  readonly across: Across;
}

/** Where the body was placed, and the ray from the camera through a point of the image. */
export interface Placed {
  readonly root: Vec3;
  readonly ray: (image: Vec3) => Vec3;
  /** The image's points, filtered. */
  readonly image: readonly Vec3[];
}

/** A bone's ends: its near joint, where the image saw its near and far ends, and how long it is. */
interface Ends {
  readonly near: Vec3;
  readonly from: Vec3;
  readonly to: Vec3;
  readonly length: number;
}

/** Of the places on the ray at the bone's length, the one whose depth is nearest the tracker's own. */
const nearestDepth = (n: Vec3, ray: Vec3, ends: { length: number; dir: Vec3 }): Vec3 => {
  const along = dot(ray, n);
  const disc = along * along - dot(n, n) + ends.length * ends.length;
  const places = disc <= 0 ? [along] : [along - Math.sqrt(disc), along + Math.sqrt(disc)];
  let lifted = ends.dir;
  let score = Infinity;
  for (const k of places) {
    const dir = normalize(sub(scale(ray, k), n), ends.dir);
    if (Math.abs(dir.z - ends.dir.z) < score) {
      score = Math.abs(dir.z - ends.dir.z);
      lifted = dir;
    }
  }
  return lifted;
};

/**
 * Length tells depth well for a bone pointing at the camera and badly for one lying across the image, where a little
 * error in its length is a large error in its angle: there the tracker's own depth counts for more. The direction
 * across the image is the image's either way.
 */
const blendDepth = (lifted: Vec3, tracked: Vec3): Vec3 => {
  const across = Math.hypot(lifted.x, lifted.y);
  const weight = Math.max(0, 1 - across);
  const z = lifted.z * weight + tracked.z * (1 - weight);
  const k = Math.sqrt(Math.max(0, 1 - z * z)) / (across || 1e-9);
  return normalize(v(lifted.x * k, lifted.y * k, z), lifted);
};

/**
 * A seen bone laid along the ray to where its far end was seen. Its near end is where the image saw it, at the depth
 * the body was placed; its far end is on the ray through where the image saw that, at the bone's length. Both ends from
 * the image, so where the body was placed matters only for its distance, and the camera's perspective is kept.
 */
const liftBone = (refining: Refining, placed: Placed, lift: Ends & { bone: BoneName }): void => {
  const seen = refining.dirs[lift.bone];
  const depth = -(placed.root.z + lift.near.z);
  if (seen.source !== "seen" || !(depth > 0.05)) {
    return;
  }
  const n = scale(placed.ray(lift.from), depth);
  const lifted = nearestDepth(n, normalize(placed.ray(lift.to)), {
    length: lift.length,
    dir: seen.dir,
  });
  const best = blendDepth(lifted, seen.dir);
  refining.dirs[lift.bone] = { ...seen, dir: best };
  refining.memory.last.set(lift.bone, { dir: best, t: refining.t, seen: true });
};

type Limb = "UpperArm" | "Thigh" | "Forearm" | "Shin";

/** Each limb bone to lift: its near joint, and the landmarks at its near and far ends. */
const LIMBS: Record<
  Limb,
  readonly ["Shoulder" | "Hip" | "Elbow" | "Knee", "Elbow" | "Knee" | "Wrist" | "Ankle"]
> = {
  UpperArm: ["Shoulder", "Elbow"],
  Thigh: ["Hip", "Knee"],
  Forearm: ["Elbow", "Wrist"],
  Shin: ["Knee", "Ankle"],
};

const liftLimbs = (
  refining: Refining,
  placed: Placed,
  step: { joints: Joints; limbs: readonly Limb[] },
) => {
  const image = (i: number) => nth(placed.image, i);
  for (const side of ["left", "right"] as const) {
    for (const limb of step.limbs) {
      const [near, far] = LIMBS[limb];
      liftBone(refining, placed, {
        bone: `${side}${limb}`,
        near: step.joints[`${side}${near}`],
        from: image(sided(side, near)),
        to: image(sided(side, far)),
        length: boneLength(refining.proportions, `${side}${limb}`),
      });
    }
  }
};

/** Depth from the image: each seen bone, nearest the hips first, laid along the ray to where its far end was seen. */
export const liftBody = (refining: Refining, placed: Placed): Joints => {
  const { dirs, proportions, across } = refining;
  const middle = (part: "Hip" | "Shoulder") =>
    mid(nth(placed.image, sided("left", part)), nth(placed.image, sided("right", part)));
  liftBone(refining, placed, {
    bone: "hips",
    near: v(0, 0, 0),
    from: middle("Hip"),
    to: middle("Shoulder"),
    length: proportions.torso,
  });
  dirs.spine = dirs.hips;
  dirs.chest = dirs.hips;
  const joints = forwardJoints(dirs, proportions, across);
  liftLimbs(refining, placed, { joints, limbs: ["UpperArm", "Thigh"] });
  const bent = forwardJoints(dirs, proportions, across);
  liftLimbs(refining, placed, { joints: bent, limbs: ["Forearm", "Shin"] });
  return forwardJoints(dirs, proportions, across);
};

/** How far above the lower ankle an ankle is taken as lifted off the floor, in meters. */
const FOOT_LIFTED = 0.08;

/** A seen foot as low as the lower one lies flat, as in the rest pose, pointing where it was seen to. */
const plantFoot = (
  refining: Refining,
  sight: Sight,
  foot: { side: "left" | "right"; low: number; ankle: Vec3 },
) => {
  const { side } = foot;
  const seen = refining.dirs[`${side}Foot`];
  if (seen.source !== "seen" || foot.ankle.y > foot.low + FOOT_LIFTED) {
    return false;
  }
  const sole = sub(pointAt(sight, sided(side, "FootIndex")), pointAt(sight, sided(side, "Heel")));
  const heading = normalize(
    v(sole.x, 0, sole.z),
    normalize(v(seen.dir.x, 0, seen.dir.z), v(0, 0, 1)),
  );
  const pitch = normalize(sub(REST.leftToe, REST.leftAnkle));
  const k = Math.hypot(pitch.x, pitch.z);
  const dir = v(heading.x * k, pitch.y, heading.z * k);
  refining.dirs[`${side}Foot`] = { ...seen, dir };
  refining.memory.last.set(`${side}Foot`, { dir, t: refining.t, seen: true });
  return true;
};

/** Planted feet, on a floor: the joints laid out again when a foot moved, or as they were. */
export const plantFeet = (refining: Refining, sight: Sight, joints: Joints): Joints => {
  const low = Math.min(joints.leftAnkle.y, joints.rightAnkle.y);
  const left = plantFoot(refining, sight, { side: "left", low, ankle: joints.leftAnkle });
  const right = plantFoot(refining, sight, { side: "right", low, ankle: joints.rightAnkle });
  return left || right
    ? forwardJoints(refining.dirs, refining.proportions, refining.across)
    : joints;
};
