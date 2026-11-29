// Two cameras on one person, frame by frame. While both see the body, their matching points are kept; once enough
// have come in, spread over time, they calibrate the pair (epipolar.ts) and the tracker's own metric world
// landmarks say how far apart the cameras stand. From then on each frame of camera A gets its world landmarks from
// both views: where each point's two rays meet, around the middle of the hips, in A's axes as the tracker gives them.
// A point only one camera sees keeps the tracker's own guess.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Frame } from "./take";
import { calibrate, turnBetween } from "./epipolar";
import { closest, rayOf, scaled } from "./triangulate";
import type { CameraPair, Match, Pinhole } from "./triangulate";
import { length, median, mid, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** One camera's view of a moment: its body landmarks, in the image and as its tracker places them, and its pinhole. */
export interface View {
  readonly image: readonly Landmark[];
  readonly world: readonly Landmark[];
  readonly pinhole: Pinhole;
}

/** What goes with camera A's frame: A's own pinhole, and camera B's view of the same moment. */
export interface Pairing {
  readonly pinhole: Pinhole;
  readonly other: View;
}

/** How sure the tracker must be of a point, in both views, to use it. */
const SURE = 0.7;

/** A point whose two rays miss each other by more than this share of its distance is not trusted. */
const MISS = 0.04;

/** Body segments whose length the tracker's world landmarks give in meters, to scale a calibration by. */
const SEGMENTS: readonly (readonly [number, number])[] = [
  [P.leftShoulder, P.rightShoulder],
  [P.leftShoulder, P.leftElbow],
  [P.rightShoulder, P.rightElbow],
  [P.leftElbow, P.leftWrist],
  [P.rightElbow, P.rightWrist],
  [P.leftShoulder, P.leftHip],
  [P.rightShoulder, P.rightHip],
  [P.leftHip, P.rightHip],
  [P.leftHip, P.leftKnee],
  [P.rightHip, P.rightKnee],
];

/** The points both views are sure of, each as its two rays. */
export const matchesOf = (viewA: View, viewB: View): Map<number, Match> => {
  const out = new Map<number, Match>();
  viewA.image.forEach((point, index) => {
    const other = viewB.image[index];
    if (other && (point.visibility ?? 1) >= SURE && (other.visibility ?? 1) >= SURE) {
      out.set(index, { a: rayOf(point, viewA.pinhole), b: rayOf(other, viewB.pinhole) });
    }
  });
  return out;
};

/** Each point both views see, where its rays meet with the pair, when they come close enough and lie ahead of both. */
export const meet = (matches: ReadonlyMap<number, Match>, pair: CameraPair): Map<number, Vec3> => {
  const out = new Map<number, Vec3>();
  for (const [index, match] of matches) {
    const hit = closest(match, pair);
    if (hit && hit.depthA > 0 && hit.depthB > 0 && hit.gap < MISS * length(hit.point)) {
      out.set(index, hit.point);
    }
  }
  return out;
};

const asVec = (point: Landmark): Vec3 => v(point.x, point.y, point.z);

/** How many meters one unit of the pair's baseline is: the tracker's segment lengths over the triangulated ones. */
const ratiosOf = (points: ReadonlyMap<number, Vec3>, world: readonly Landmark[]): number[] =>
  SEGMENTS.flatMap(([from, to]) => {
    const start = points.get(from);
    const end = points.get(to);
    const tracked = [world[from], world[to]];
    const seen = start && end ? length(sub(start, end)) : 0;
    const [one, other] = tracked;
    return one && other && seen > 1e-6 ? [length(sub(asVec(one), asVec(other))) / seen] : [];
  });

/** A calibrated pair of cameras: how B stands from A, in meters. */
export interface CameraRig {
  readonly pair: CameraPair;
  /** How far apart the cameras are, in meters. */
  readonly baseline: number;
  /** The share of kept matches that fit the calibration. */
  readonly inliers: number;
}

interface Kept {
  readonly matches: Map<number, Match>;
  readonly world: readonly Landmark[];
  /** The same points as each camera's tracker places them, for a first guess at the turn between the cameras. */
  readonly placed: readonly Match[];
}

const asVecs = (matches: ReadonlyMap<number, Match>, viewA: View, viewB: View): Match[] =>
  [...matches.keys()].flatMap((index) => {
    const one = viewA.world[index];
    const other = viewB.world[index];
    return one && other ? [{ a: asVec(one), b: asVec(other) }] : [];
  });

/** Learns a CameraRig from moments both cameras saw. */
export class CameraRigCalibrator {
  private readonly kept: Kept[] = [];

  constructor(private readonly limit = 240) {}

  /** Keeps one moment, A's frame and B's view of it; false when they don't share enough sure points. */
  add(frame: Frame, pairing: Pairing): boolean {
    if (!frame.pose) {
      return false;
    }
    const own = { ...frame.pose, pinhole: pairing.pinhole };
    const matches = matchesOf(own, pairing.other);
    if (matches.size < 8) {
      return false;
    }
    this.kept.push({
      matches,
      world: frame.pose.world,
      placed: asVecs(matches, own, pairing.other),
    });
    if (this.kept.length > this.limit) {
      this.kept.splice(Math.floor(Math.random() * this.limit), 1);
    }
    return true;
  }

  get moments(): number {
    return this.kept.length;
  }

  /** The rig from what is kept, or null when it has too little or nothing fits. */
  calibrate(tolerance?: number): CameraRig | null {
    const all = this.kept.flatMap((moment) => [...moment.matches.values()]);
    const unit = calibrate(
      all,
      turnBetween(this.kept.flatMap((moment) => moment.placed)),
      tolerance,
    );
    if (!unit || unit.inliers < 0.35) {
      return null;
    }
    const ratios = this.kept.flatMap((moment) =>
      ratiosOf(meet(moment.matches, unit.pair), moment.world),
    );
    const baseline = median(ratios);
    if (!Number.isFinite(baseline) || baseline <= 0) {
      return null;
    }
    return { pair: scaled(unit.pair, baseline), baseline, inliers: unit.inliers };
  }
}

/** A's frame with its body's world landmarks from both views, where the hips are seen by both; else as it was. */
export const triangulateFrame = (rig: CameraRig, frame: Frame, pairing: Pairing): Frame => {
  if (!frame.pose) {
    return frame;
  }
  const { image, world } = frame.pose;
  const points = meet(
    matchesOf({ image, world, pinhole: pairing.pinhole }, pairing.other),
    rig.pair,
  );
  const left = points.get(P.leftHip);
  const right = points.get(P.rightHip);
  if (!left || !right) {
    return frame;
  }
  const hips = mid(left, right);
  const both = world.map((point, index) => {
    const met = points.get(index);
    return met ? { ...point, x: met.x - hips.x, y: met.y - hips.y, z: met.z - hips.z } : point;
  });
  return { ...frame, pose: { image, world: both } };
};
