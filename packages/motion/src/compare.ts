// Measures for judging a solve: how far two takes' bodies differ bone by bone, how much a body shakes, how long the
// parts were seen, and how far one take lags another. They are what experiments report and what tests hold to.
import { BONE_NAMES, JOINTS } from "./skeleton";
import type { BoneName, JointName } from "./skeleton";
import type { Body } from "./solve";
import { angleBetween, conjugate, length, qmul, rotate, sub, v } from "./vec";
import type { Quat } from "./vec";
import { nth } from "./nth";

export interface BoneDifference {
  /** Mean and largest angle between the two bodies' bones, in degrees. */
  readonly mean: number;
  readonly max: number;
  /** How much of it is where the bone points (the angle between their lengths), and how much its twist about its length. */
  readonly direction: number;
  readonly twist: number;
}

const DEGREES = 180 / Math.PI;

type BoneFrames = readonly { readonly bones: Readonly<Record<BoneName, Quat>> }[];

/** One bone's difference in one frame: the whole angle, the direction's, and the twist's, in degrees. */
const differenceOf = (
  first: Quat,
  second: Quat,
): { readonly angle: number; readonly direction: number; readonly twist: number } => {
  const firstY = rotate(first, v(0, 1, 0));
  const secondY = rotate(second, v(0, 1, 0));
  const dot = firstY.x * secondY.x + firstY.y * secondY.y + firstY.z * secondY.z;
  // The twist: the turn from one to the other about the bone's length, once its direction is set right.
  const turn = qmul(conjugate(second), first);
  return {
    angle: angleBetween(first, second) * DEGREES,
    direction: Math.acos(Math.max(-1, Math.min(1, dot))) * DEGREES,
    twist: 2 * Math.atan2(Math.abs(turn.y), Math.abs(turn.w)) * DEGREES,
  };
};

const meanOf = (values: readonly number[]): number =>
  values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : NaN;

/** Bone by bone, how far apart two sequences of bone frames are, frame for frame, in degrees. */
export const boneDifference = (
  first: BoneFrames,
  second: BoneFrames,
  only?: (bone: BoneName, frame: number) => boolean,
): Record<BoneName, BoneDifference> => {
  const out = {} as Record<BoneName, BoneDifference>;
  const n = Math.min(first.length, second.length);
  for (const bone of BONE_NAMES) {
    const frames = [];
    for (let i = 0; i < n; i++) {
      if (!only || only(bone, i)) {
        frames.push(differenceOf(nth(first, i).bones[bone], nth(second, i).bones[bone]));
      }
    }
    out[bone] = {
      mean: meanOf(frames.map((frame) => frame.angle)),
      max: Math.max(0, ...frames.map((frame) => frame.angle)),
      direction: meanOf(frames.map((frame) => frame.direction)),
      twist: meanOf(frames.map((frame) => frame.twist)),
    };
  }
  return out;
};

/**
 * How much each joint shakes: the mean size of its acceleration, in m/s², over frames where it was seen. A still
 * joint seen through noise shows its noise here; a moving one, its noise and its movement.
 */
export const jitter = (bodies: readonly Body[]): Record<JointName, number> => {
  const out = {} as Record<JointName, number>;
  for (const name of JOINTS) {
    let sum = 0;
    let count = 0;
    for (let i = 2; i < bodies.length; i++) {
      const [bodyA, bodyB, bodyC] = [nth(bodies, i - 2), nth(bodies, i - 1), nth(bodies, i)];
      if ([bodyA, bodyB, bodyC].some((x) => x.joints[name].source !== "seen")) {
        continue;
      }
      const dt = (bodyC.t - bodyA.t) / 2000;
      if (dt <= 0) {
        continue;
      }
      const acc = sub(
        sub(bodyC.joints[name].p, bodyB.joints[name].p),
        sub(bodyB.joints[name].p, bodyA.joints[name].p),
      );
      sum += length(acc) / (dt * dt);
      count++;
    }
    out[name] = count ? sum / count : NaN;
  }
  return out;
};

/** The share of frames each joint was seen in. */
export const coverage = (bodies: readonly Body[]): Record<JointName, number> => {
  const out = {} as Record<JointName, number>;
  for (const name of JOINTS) {
    out[name] = bodies.length
      ? bodies.filter((body) => body.joints[name].source === "seen").length / bodies.length
      : 0;
  }
  return out;
};

/**
 * How many frames `b` trails `a` by, the shift that makes a joint's path in `b` best match its path in `a`, searched up
 * to `most` frames each way: a smoothed solve against an unsmoothed one shows the smoothing's lag.
 */
export const lag = (
  bodyA: readonly Body[],
  bodyB: readonly Body[],
  joint: JointName,
  most = 15,
): number => {
  let best = 0;
  let bestErr = Infinity;
  for (let shift = -most; shift <= most; shift++) {
    let err = 0;
    let count = 0;
    for (let i = Math.max(0, -shift); i < Math.min(bodyA.length, bodyB.length - shift); i++) {
      err += length(sub(nth(bodyA, i).joints[joint].p, nth(bodyB, i + shift).joints[joint].p)) ** 2;
      count++;
    }
    if (count && err / count < bestErr) {
      bestErr = err / count;
      best = shift;
    }
  }
  return best;
};
