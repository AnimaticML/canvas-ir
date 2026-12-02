// Measures for judging a solve: how far two takes' bodies differ bone by bone, how much a body shakes, how long the
// parts were seen, and how far one take lags another. They are what experiments report and what tests hold to.
import { BONE_NAMES, JOINTS } from "./skeleton";
import type { BoneName, JointName } from "./skeleton";
import type { Body } from "./solve";
import { add, angleBetween, conjugate, length, qmul, rotate, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";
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
      frames.push(i);
    }
    const differences = frames
      .filter((i) => !only || only(bone, i))
      .map((i) => differenceOf(nth(first, i).bones[bone], nth(second, i).bones[bone]));
    out[bone] = {
      mean: meanOf(differences.map((frame) => frame.angle)),
      max: Math.max(0, ...differences.map((frame) => frame.angle)),
      direction: meanOf(differences.map((frame) => frame.direction)),
      twist: meanOf(differences.map((frame) => frame.twist)),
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
    const sizes = [];
    for (let i = 2; i < bodies.length; i++) {
      sizes.push(accelerationAt([nth(bodies, i - 2), nth(bodies, i - 1), nth(bodies, i)], name));
    }
    out[name] = meanOf(sizes.filter((size) => !Number.isNaN(size)));
  }
  return out;
};

/** The size of a joint's acceleration over three frames, or NaN when it wasn't seen in all three. */
const accelerationAt = (frames: readonly [Body, Body, Body], name: JointName): number => {
  const [first, , last] = frames;
  const dt = (last.t - first.t) / 2000;
  if (dt <= 0 || frames.some((body) => body.joints[name].source !== "seen")) {
    return NaN;
  }
  const [from, via, to] = frames.map((body) => body.joints[name].p) as [Vec3, Vec3, Vec3];
  return length(sub(sub(to, via), sub(via, from))) / (dt * dt);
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
 * How many frames the second take trails the first by, the shift that makes a joint's path in it best match its path in the first, searched up
 * to `most` frames each way: a smoothed solve against an unsmoothed one shows the smoothing's lag.
 */
export const lag = (
  takes: readonly [readonly Body[], readonly Body[]],
  joint: JointName,
  most = 15,
): number => {
  let best = 0;
  let bestErr = Infinity;
  for (let shift = -most; shift <= most; shift++) {
    const err = shiftError(takes, joint, shift);
    if (err < bestErr) {
      bestErr = err;
      best = shift;
    }
  }
  return best;
};

/** The mean squared distance between a joint's path in the first take and in the second shifted by `shift` frames. */
const shiftError = (
  takes: readonly [readonly Body[], readonly Body[]],
  joint: JointName,
  shift: number,
): number => {
  const [first, second] = takes;
  const errors = [];
  for (let i = Math.max(0, -shift); i < Math.min(first.length, second.length - shift); i++) {
    errors.push(
      length(sub(nth(first, i).joints[joint].p, nth(second, i + shift).joints[joint].p)) ** 2,
    );
  }
  return errors.length ? meanOf(errors) : Infinity;
};

/** The lower ankle's side in a body, and where it is in the camera's space; null without a root. */
const lowerAnkle = (body: Body) => {
  const side = body.joints.leftAnkle.p.y <= body.joints.rightAnkle.p.y ? "left" : "right";
  return body.root ? { side, at: add(body.root, body.joints[`${side}Ankle`].p) } : null;
};

/**
 * How far the lower foot moves from one frame to the next, on average, in meters, while it stays the lower one: what a
 * planted foot slides by, for a take where the feet stay put.
 */
export const footSlide = (bodies: readonly Body[]): number => {
  const moves = bodies.slice(1).flatMap((body, i) => {
    const [now, before] = [lowerAnkle(body), lowerAnkle(nth(bodies, i))];
    return now && before && now.side === before.side && body.seen
      ? [length(sub(now.at, before.at))]
      : [];
  });
  return moves.reduce((sum, each) => sum + each, 0) / Math.max(1, moves.length);
};
