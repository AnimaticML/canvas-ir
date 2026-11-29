// Made-up hands: an open hand's 21 points, curled into a grip and pinched, set on the wrist along the hand bone.
import { H } from "./landmarks";
import { add, axisAngle, rotate, scale, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";
import { nth } from "./nth";

/** An open hand's 21 points, for a hand 0.095 m from wrist to middle knuckle: x across toward the index, y along it. */
const OPEN_HAND: readonly [number, number, number][] = [
  [0, 0, 0],
  [0.025, 0.025, 0.012],
  [0.045, 0.045, 0.022],
  [0.06, 0.068, 0.028],
  [0.07, 0.092, 0.032],
  [0.025, 0.09, 0],
  [0.028, 0.13, 0],
  [0.03, 0.155, 0],
  [0.031, 0.175, 0],
  [0, 0.095, 0],
  [0, 0.14, 0],
  [0, 0.167, 0],
  [0, 0.19, 0],
  [-0.02, 0.09, 0],
  [-0.022, 0.13, 0],
  [-0.024, 0.153, 0],
  [-0.025, 0.172, 0],
  [-0.038, 0.08, 0],
  [-0.042, 0.11, 0],
  [-0.045, 0.128, 0],
  [-0.047, 0.145, 0],
];

const CHAINS = [
  [1, 2, 3, 4],
  [5, 6, 7, 8],
  [9, 10, 11, 12],
  [13, 14, 15, 16],
  [17, 18, 19, 20],
] as const;

/** Where a hand is: the hand bone's frame, the wrist, and the hand's size from wrist to middle knuckle. */
export interface HandPlace {
  readonly frame: Quat;
  readonly wrist: Vec3;
  readonly size: number;
}

/** How a hand is held: curled 0 open to 1 a fist, and its thumb and index tips pinched together 0 to 1. */
export interface HandShape {
  readonly grip?: number;
  readonly pinch?: number;
}

/** Each joint of a finger bends by a share of the curl, toward the palm, about the axis across the hand. */
const curl = (local: Vec3[], chain: readonly number[], angle: number) => {
  const quat = axisAngle(v(1, 0, 0), angle);
  chain.slice(0, -1).forEach((pivotIndex, i) => {
    const pivot = nth(local, pivotIndex);
    for (const index of chain.slice(i + 1)) {
      local[index] = add(pivot, rotate(quat, sub(nth(local, index), pivot)));
    }
  });
};

/** The thumb and index tips meet halfway, the joints before them following part of the way. */
const pinchTips = (local: Vec3[], pinch: number) => {
  const meet = scale(add(nth(local, H.thumbTip), nth(local, H.indexTip)), 0.5);
  for (const [tip, chain] of [
    [H.thumbTip, CHAINS[0]],
    [H.indexTip, CHAINS[1]],
  ] as const) {
    const shift = scale(sub(meet, nth(local, tip)), pinch);
    chain.forEach((index, i) => {
      local[index] = add(nth(local, index), scale(shift, i / (chain.length - 1)));
    });
  }
};

/**
 * A hand's points in body space: the open hand scaled to its size, its fingers curled toward the palm by `grip`, its
 * thumb and index tips brought together by `pinch`, set on the wrist along the hand bone's frame.
 */
export const handPoints = (
  side: "left" | "right",
  place: HandPlace,
  shape: HandShape = {},
): Vec3[] => {
  const k = place.size / 0.095;
  const grip = shape.grip ?? 0;
  // The palm faces the frame's -z for a left hand and +z for a right one (their frames mirror each other).
  const palm = side === "left" ? -1 : 1;
  const local = OPEN_HAND.map(([x, y, z]) => v(x * k, y * k, z * k * palm));
  CHAINS.forEach((chain, i) => {
    curl(local, chain, -palm * (i === 0 ? grip * 0.5 : grip) * (Math.PI / 2.4));
  });
  if ((shape.pinch ?? 0) > 0) {
    pinchTips(local, shape.pinch ?? 0);
  }
  return local.map((vec) => add(place.wrist, rotate(place.frame, vec)));
};
