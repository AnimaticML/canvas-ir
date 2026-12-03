// The body's centre of mass, for balance (lean.ts). Each body part's share of the mass and where its own centre lies
// are the usual ones for an adult (Winter, Biomechanics and Motor Control of Human Movement).
import type { Joints } from "./skeleton";
import type { JointName } from "./skeleton";
import { add, lerp, scale, v } from "./vec";
import type { Vec3 } from "./vec";

/** Each part: its share of the body's mass, and where its centre is, a share of the way from one joint to another. */
const PARTS: readonly (readonly [number, JointName, JointName, number])[] = [
  [0.497, "hips", "neck", 0.45],
  [0.081, "neck", "head", 1],
  ...(["left", "right"] as const).flatMap(
    (side) =>
      [
        [0.028, `${side}Shoulder`, `${side}Elbow`, 0.436],
        [0.016, `${side}Elbow`, `${side}Wrist`, 0.43],
        [0.006, `${side}Wrist`, `${side}HandTip`, 0.5],
        [0.1, `${side}Hip`, `${side}Knee`, 0.433],
        [0.0465, `${side}Knee`, `${side}Ankle`, 0.433],
        [0.0145, `${side}Ankle`, `${side}Toe`, 0.5],
      ] as const,
  ),
];

/** The body's centre of mass, in the joints' space. */
export const centerOfMass = (joints: Joints): Vec3 => {
  let sum = v(0, 0, 0);
  let mass = 0;
  for (const [share, from, to, along] of PARTS) {
    sum = add(sum, scale(lerp(joints[from], joints[to], along), share));
    mass += share;
  }
  return scale(sum, 1 / mass);
};
