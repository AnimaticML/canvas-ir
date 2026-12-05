// Learning how two cameras stand from moments both saw. Each moment's matching points are kept; once enough have come
// in, spread over the person's movement, the pair is calibrated (epipolar.ts), and so is each camera's field of view:
// a wrong one bends the body seen from both, so that its bones stretch and shrink as it moves, and the right one is
// where they keep their lengths best. The scale, how far apart the cameras are, comes from the person's height when it
// is known, and else from the tracker's own lengths of their limbs.
import { calibrate, turnBetween } from "./epipolar";
import type { Calibration } from "./epipolar";
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import { proportionsFor } from "./skeleton";
import type { Proportions } from "./skeleton";
import type { Frame } from "./take";
import { meet, scaled } from "./triangulate";
import type { CameraPair, Match } from "./triangulate";
import { matchesOf } from "./two-view-match";
import { bestSides, swappedSides } from "./two-view-sides";
import type { CameraRig, Pairing, View } from "./two-view-match";
import { length, median, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** The limbs whose lengths keep the body's shape and set its scale: their ends, and their length in proportions. */
const LIMBS: readonly (readonly [number, number, keyof Proportions])[] = [
  [P.leftShoulder, P.leftElbow, "upperArm"],
  [P.rightShoulder, P.rightElbow, "upperArm"],
  [P.leftElbow, P.leftWrist, "forearm"],
  [P.rightElbow, P.rightWrist, "forearm"],
  [P.leftHip, P.leftKnee, "thigh"],
  [P.rightHip, P.rightKnee, "thigh"],
  [P.leftKnee, P.leftAnkle, "shin"],
  [P.rightKnee, P.rightAnkle, "shin"],
];

const asVec = (point: Landmark): Vec3 => v(point.x, point.y, point.z);

/** A moment with the other camera's view replaced. */
const withOther = (moment: { own: View }, other: View): CalibrationMoment => ({
  own: moment.own,
  other,
  placed: placedOf({ own: moment.own, other }),
});

/** A moment kept for calibrating, as `snapshot` gives it and `CameraRigCalibrator.from` takes it back. */
export interface CalibrationMoment {
  readonly own: View;
  readonly other: View;
  /** The same points as each camera's tracker places them, for a first guess at the turn between the cameras. */
  readonly placed: readonly Match[];
}

const placedOf = (moment: { own: View; other: View }): Match[] =>
  [...matchesOf(moment.own, moment.other).keys()].flatMap((index) => {
    const one = moment.own.world[index];
    const other = moment.other.world[index];
    return one && other ? [{ a: asVec(one), b: asVec(other) }] : [];
  });

/** Each limb's length in every moment it was met in. */
const limbLengths = (moments: readonly ReadonlyMap<number, Vec3>[]): number[][] =>
  LIMBS.map(([from, to]) =>
    moments.flatMap((points) => {
      const start = points.get(from);
      const end = points.get(to);
      return start && end ? [length(sub(start, end))] : [];
    }),
  );

/** How much the limbs stretch and shrink from moment to moment, over their lengths: 0 for a rigid body. */
const stretch = (lengths: readonly (readonly number[])[]): number => {
  const spreads = lengths
    .filter((list) => list.length >= 10)
    .map((list) => {
      const mean = list.reduce((sum, value) => sum + value, 0) / list.length;
      const variance = list.reduce((sum, value) => sum + (value - mean) ** 2, 0) / list.length;
      return Math.sqrt(variance) / mean;
    });
  return spreads.length
    ? spreads.reduce((sum, value) => sum + value, 0) / spreads.length
    : Infinity;
};

interface Fit {
  readonly focal: CameraRig["focal"];
  readonly unit: Calibration;
  readonly met: Map<number, Vec3>[];
  readonly stretch: number;
}

/** Focal lengths are looked for from this much shorter to this much longer than the pinholes say. */
const FOCAL_RANGE: readonly [number, number] = [0.7, 1.5];

/** Golden-section search for the least of `cost` over [low, high], in `steps` evaluations. */
const leastOf = (
  cost: (at: number) => number,
  range: readonly [number, number],
  steps: number,
): number => {
  const golden = (Math.sqrt(5) - 1) / 2;
  let [low, high] = range;
  let left = high - golden * (high - low);
  let right = low + golden * (high - low);
  let [atLeft, atRight] = [cost(left), cost(right)];
  for (let step = 2; step < steps; step++) {
    if (atLeft < atRight) {
      [high, right, atRight] = [right, left, atLeft];
      left = high - golden * (high - low);
      atLeft = cost(left);
    } else {
      [low, left, atLeft] = [left, right, atRight];
      right = low + golden * (high - low);
      atRight = cost(right);
    }
  }
  return atLeft < atRight ? left : right;
};

export interface CalibrateOptions {
  /** How far a match may be from fitting, in squared normalized image units. */
  readonly tolerance?: number;
  /** The person's height in meters, when known: the scale then comes from it. */
  readonly height?: number | undefined;
  /**
   * Whether to look for each camera's field of view (true, the default), keep the pinholes' (false), or use focal
   * lengths found before, as a rig's `focal`.
   */
  readonly focal?: boolean | CameraRig["focal"];
  /** Where to start from instead of the trackers' rough turn: a pair as it was put by hand, to fit from there. */
  readonly from?: CameraPair | undefined;
}

/** How long a limb is known to be, from the person's proportions or else as the tracker placed it. */
const knownLength = (
  [from, to, part]: (typeof LIMBS)[number],
  world: readonly Landmark[],
  proportions: Proportions | null,
): number => {
  if (proportions) {
    return proportions[part];
  }
  const [start, end] = [world[from], world[to]];
  return start && end ? length(sub(asVec(start), asVec(end))) : 0;
};

/** A limb's known length over its length as met, when both are there. */
const ratioOf = (
  limb: (typeof LIMBS)[number],
  seen: {
    points: ReadonlyMap<number, Vec3>;
    world: readonly Landmark[];
    proportions: Proportions | null;
  },
): number[] => {
  const start = seen.points.get(limb[0]);
  const end = seen.points.get(limb[1]);
  const met = start && end ? length(sub(start, end)) : 0;
  const known = knownLength(limb, seen.world, seen.proportions);
  return met > 1e-6 && known > 0 ? [known / met] : [];
};

/**
 * The person's limb lengths in meters: from their height when given, else as both cameras saw them, each limb's
 * median over the moments, left and right together; the rest of the body as for a person of average height.
 */
const lengthsOf = (
  met: readonly ReadonlyMap<number, Vec3>[],
  meters: number,
  height: number | undefined,
) => {
  const base = proportionsFor(height);
  if (height) {
    return base;
  }
  const seen = limbLengths(met);
  const parts = new Map<keyof Proportions, number[]>();
  LIMBS.forEach(([, , part], index) => {
    parts.set(part, [...(parts.get(part) ?? []), ...(seen[index] ?? [])]);
  });
  const learned = { ...base };
  for (const [part, lengths] of parts) {
    learned[part] = lengths.length >= 10 ? median(lengths) * meters : base[part];
  }
  return learned;
};

/** How much of the points' fit a field of view found may lose against the pinholes' own, as a share of them. */
const FIT_LOSS = 0.03;

/** Learns a CameraRig from moments both cameras saw. */
export class CameraRigCalibrator {
  private readonly kept: CalibrationMoment[] = [];

  /** The moments kept, with the other view's left and right read as calibrating found they meet best. */
  private oriented: readonly CalibrationMoment[] = [];

  /** Whether the other camera's tracker names left and right the other way round over the moments kept. */
  private swapped = false;

  /** Where calibrating starts from, when it was given one. */
  private start: CameraPair | null = null;

  constructor(private readonly limit = 240) {}

  /** Keeps one moment, A's frame and B's view of it; false when they don't share enough sure points. */
  add(frame: Frame, pairing: Pairing): boolean {
    if (!frame.pose) {
      return false;
    }
    const own = { ...frame.pose, pinhole: pairing.pinhole };
    if (matchesOf(own, pairing.other).size < 8) {
      return false;
    }
    const moment = { own, other: pairing.other };
    this.kept.push({ ...moment, placed: placedOf(moment) });
    if (this.kept.length > this.limit) {
      this.kept.splice(Math.floor(Math.random() * this.limit), 1);
    }
    return true;
  }

  get moments(): number {
    return this.kept.length;
  }

  /** The moments kept, as plain data: to calibrate from elsewhere, as a worker does. */
  get snapshot(): readonly CalibrationMoment[] {
    return [...this.kept];
  }

  /** A calibrator holding these moments. */
  static from(moments: readonly CalibrationMoment[]): CameraRigCalibrator {
    const calibrator = new CameraRigCalibrator(Math.max(moments.length, 1));
    calibrator.kept.push(...moments);
    return calibrator;
  }

  /** The calibration with both cameras' focal lengths scaled so, and how much the body seen with it stretches. */
  private fit(
    focal: CameraRig["focal"],
    tolerance: number | undefined,
    moments: readonly CalibrationMoment[] = this.oriented,
  ): Fit | null {
    const matches = moments.map((moment) => matchesOf(moment.own, moment.other, focal));
    const all = matches.flatMap((each) => [...each.values()]);
    const unit = calibrate(
      all,
      this.start ?? turnBetween(moments.flatMap((moment) => moment.placed)),
      tolerance,
    );
    if (!unit || unit.inliers < 0.35) {
      return null;
    }
    const met = matches.map((each) => meet(each, unit.pair));
    return { focal, unit, met, stretch: stretch(limbLengths(met)) };
  }

  /** The focal lengths that keep the body's limbs the steadiest: one for both, then each camera's own. */
  private bestFocal(tolerance: number | undefined): CameraRig["focal"] {
    const cost = (focal: CameraRig["focal"]) => this.fit(focal, tolerance)?.stretch ?? Infinity;
    const both = leastOf((k) => cost({ a: k, b: k }), FOCAL_RANGE, 10);
    const near: [number, number] = [both * 0.85, both * 1.15];
    const focalA = leastOf((k) => cost({ a: k, b: both }), near, 7);
    const focalB = leastOf((k) => cost({ a: focalA, b: k }), near, 7);
    // Too little movement says little about the field of view: keep the pinholes' unless the limbs clearly steady.
    const found = { a: focalA, b: focalB };
    return this.better(found, tolerance) ? found : { a: 1, b: 1 };
  }

  /**
   * Whether focal lengths found beat the pinholes' own: the limbs clearly steadier, and the points fitting about as
   * well. A wrong field of view can steady the limbs by shrinking the scene, while fewer of the points fit it.
   */
  private better(found: CameraRig["focal"], tolerance: number | undefined): boolean {
    const [fitFound, fitUnit] = [this.fit(found, tolerance), this.fit({ a: 1, b: 1 }, tolerance)];
    if (!fitFound || !fitUnit) {
      return !!fitFound;
    }
    const steadier = fitFound.stretch < 0.85 * fitUnit.stretch;
    return steadier && fitFound.unit.inliers >= fitUnit.unit.inliers - FIT_LOSS;
  }

  private focalFor(options: CalibrateOptions): CameraRig["focal"] {
    if (options.focal === false) {
      return { a: 1, b: 1 };
    }
    return options.focal === undefined || options.focal === true
      ? this.bestFocal(options.tolerance)
      : options.focal;
  }

  /**
   * Each moment's other view with its left and right as they meet this camera's best (two-view-sides.ts): first all
   * of them one way or the other, whichever fits more of the points, then each moment on its own with that fit.
   */
  private orient(tolerance: number | undefined): void {
    const unit = { a: 1, b: 1 };
    const swapped = this.kept.map((moment) => withOther(moment, swappedSides(moment.other)));
    const [named, other] = [
      this.fit(unit, tolerance, this.kept),
      this.fit(unit, tolerance, swapped),
    ];
    const flip = (other?.unit.inliers ?? 0) > (named?.unit.inliers ?? 0);
    const rough = flip ? other : named;
    this.swapped = flip;
    if (!rough) {
      this.oriented = flip ? swapped : this.kept;
      return;
    }
    // Each moment read the way the moments as a whole meet best, unless it clearly meets the other way.
    const rig = { pair: rough.unit.pair, focal: unit, swapped: flip };
    this.oriented = this.kept.map((moment) =>
      withOther(moment, bestSides(moment.own, moment.other, rig)),
    );
  }

  /** The rig from what is kept, or null when it has too little or nothing fits. */
  calibrate(options: CalibrateOptions = {}): CameraRig | null {
    this.start = options.from ?? null;
    this.orient(options.tolerance);
    const focal = this.focalFor(options);
    const fitted = this.fit(focal, options.tolerance);
    if (!fitted) {
      return null;
    }
    const baseline = this.scaleOf(fitted, options.height);
    if (!Number.isFinite(baseline) || baseline <= 0) {
      return null;
    }
    return {
      pair: scaled(fitted.unit.pair, baseline),
      baseline,
      inliers: fitted.unit.inliers,
      focal,
      stretch: fitted.stretch,
      lengths: lengthsOf(fitted.met, baseline, options.height),
      swapped: this.swapped,
    };
  }

  /** How many meters one unit of the baseline is: the limbs' known lengths over their lengths as met. */
  private scaleOf(fitted: Fit, height: number | undefined): number {
    const proportions = height ? proportionsFor(height) : null;
    const ratios = fitted.met.flatMap((points, moment) => {
      const world = this.oriented[moment]?.own.world ?? [];
      return LIMBS.flatMap((limb) => ratioOf(limb, { points, world, proportions }));
    });
    return median(ratios);
  }
}
