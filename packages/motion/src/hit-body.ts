// The body as a few simple shapes for touching things: a capsule along each limb bone and across the hips and
// shoulders, the trunk and the head, each as thick as a person of these proportions is there. Not the character's
// mesh, which is another person's shape and thousands of triangles: about 20 capsules, checked against a table or a
// ball in microseconds (contact.ts), and what a physics engine would be given to push things with.
import type { JointName, Joints, Proportions } from "./skeleton";
import { add, distance, lerp, scale, v } from "./vec";
import type { Vec3 } from "./vec";
import { nearestSurface } from "./world-objects";
import type { Surface, WorldObject } from "./world-objects";

export interface Capsule {
  readonly name: string;
  readonly from: Vec3;
  readonly to: Vec3;
  readonly radius: number;
}

/** Each capsule: from one joint to another, and how thick, as a share of the torso's length (0.5 m in most adults). */
const SHAPES: readonly (readonly [string, JointName, JointName, number])[] = [
  ["trunk", "hips", "neck", 0.26],
  ["hips", "leftHip", "rightHip", 0.18],
  ["shoulders", "leftShoulder", "rightShoulder", 0.11],
  ["head", "head", "head", 0.2],
  ["leftUpperArm", "leftShoulder", "leftElbow", 0.09],
  ["leftForearm", "leftElbow", "leftWrist", 0.07],
  ["leftHand", "leftWrist", "leftHandTip", 0.05],
  ["rightUpperArm", "rightShoulder", "rightElbow", 0.09],
  ["rightForearm", "rightElbow", "rightWrist", 0.07],
  ["rightHand", "rightWrist", "rightHandTip", 0.05],
  ["leftThigh", "leftHip", "leftKnee", 0.14],
  ["leftShin", "leftKnee", "leftAnkle", 0.1],
  ["leftFoot", "leftAnkle", "leftToe", 0.08],
  ["rightThigh", "rightHip", "rightKnee", 0.14],
  ["rightShin", "rightKnee", "rightAnkle", 0.1],
  ["rightFoot", "rightAnkle", "rightToe", 0.08],
];

/** The head's capsule sits this far above the head joint (the ears), as a share of the torso. */
const HEAD_UP = 0.08;

/** The body's capsules where it stands: its joints (in body space) put at `root`, thick as these proportions are. */
export const hitBody = (joints: Joints, root: Vec3, proportions: Proportions): Capsule[] =>
  SHAPES.map(([name, from, to, share]) => {
    const lift = name === "head" ? v(0, HEAD_UP * proportions.torso, 0) : v(0, 0, 0);
    return {
      name,
      from: add(add(root, joints[from]), lift),
      to: add(add(root, joints[to]), lift),
      radius: (share * proportions.torso) / 2,
    };
  });

/** How many points along a capsule are tried for the nearest surface. */
const ALONG = 6;

/** A capsule's nearest surface among the objects: how far its skin is from it (less than 0 into it), and where. */
export const capsuleSurface = (
  capsule: Capsule,
  objects: readonly WorldObject[],
): (Surface & { readonly point: Vec3; readonly object: WorldObject }) | null => {
  const steps = distance(capsule.from, capsule.to) > 0 ? ALONG : 1;
  let best: (Surface & { point: Vec3; object: WorldObject }) | null = null;
  for (let k = 0; k < steps; k++) {
    const point = lerp(capsule.from, capsule.to, steps > 1 ? k / (steps - 1) : 0);
    const surface = nearestSurface(objects, point);
    if (surface && (!best || surface.distance < best.distance)) {
      best = { ...surface, point };
    }
  }
  return best && { ...best, distance: best.distance - capsule.radius };
};

/** How far a capsule must move, and which way, to come out of every object it is in; none when it isn't in one. */
export const pushOut = (capsule: Capsule, objects: readonly WorldObject[]): Vec3 => {
  const surface = capsuleSurface(capsule, objects);
  return surface && surface.distance < 0 ? scale(surface.normal, -surface.distance) : v(0, 0, 0);
};

/** A capsule moved by `shift`. */
export const moved = (capsule: Capsule, shift: Vec3): Capsule => ({
  ...capsule,
  from: add(capsule.from, shift),
  to: add(capsule.to, shift),
});

