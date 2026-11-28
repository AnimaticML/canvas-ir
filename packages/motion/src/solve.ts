// From what the tracker saw to a body: each frame's landmarks are filtered, fitted to the skeleton at this person's own
// proportions (learned as the take goes), with what isn't seen held a moment and then eased to what the setup says it
// most likely is doing, and placed in front of the camera where the image says it stands.
//
// The result keeps its bones the same length from frame to frame, says how sure it is of each joint, and gives each
// bone's rotation, which is what a character is driven from.
import type { Correction } from "./correct";
import { FILTER_DEFAULTS, PointsFilter } from "./filter";
import type { FilterOptions } from "./filter";
import { FINGERS, H, P } from "./landmarks";
import type { Landmark } from "./landmarks";
import {
  BONES,
  BONE_NAMES,
  BONE_PARENT,
  JOINTS,
  boneLength,
  proportionsFor,
  restPose,
} from "./skeleton";
import type { BoneName, JointName, Joints, Proportions } from "./skeleton";
import { SETUPS } from "./setups";
import type { Setup, SetupId } from "./setups";
import type { CameraInfo, Frame, HandObservation, Take } from "./take";
import {
  add,
  conjugate,
  cross,
  distance,
  dot,
  frame,
  length,
  lerp,
  median,
  mid,
  normalize,
  qmul,
  scale,
  sub,
  v,
} from "./vec";
import type { Quat, Vec3 } from "./vec";
import { nth } from "./nth";

export interface SolveOptions {
  readonly setup: SetupId;
  /** The person's height in meters, when known: sets the scale before the take has shown enough to measure. */
  readonly height?: number;
  /** Smoothing; false to take the landmarks as they come. */
  readonly filter?: FilterOptions | false;
  /** How visible a landmark must be to count as seen, 0 to 1. */
  readonly visible?: number;
  /** Whether to keep learning the person's proportions from what is seen. Default true. */
  readonly calibrate?: boolean;
  /** How long a part that went out of sight is held where it was before easing to its likely pose, in milliseconds. */
  readonly hold?: number;
  /**
   * Whether limbs and the torso take their depth from the image: each bone is laid along the ray through where the
   * image saw its far end, at its known length from its near end, with the tracker's own depth only choosing between
   * the two places that fit. The tracker's 3D points are good across the image and poor in depth. Default true.
   */
  readonly lift?: boolean;
  /**
   * Whether a standing person's feet are laid on the floor, where the setup has one: a foot whose ankle is as low as
   * the lower of the two is taken as planted, flat as in the rest pose, turned the way the tracker saw it point.
   * The tracker's feet point steeply down at the camera, and a planted foot can't. Default true.
   */
  readonly floor?: boolean;
  /** A learned correction of the tracker's 3D points, applied before anything else (see correct.ts). */
  readonly correction?: Correction;
}

export type JointSource = "seen" | "held" | "assumed";

export interface JointState {
  /** Where the joint is, in body space (see skeleton.ts). */
  readonly p: Vec3;
  readonly confidence: number;
  readonly source: JointSource;
}

export interface HandState {
  readonly side: "left" | "right";
  /** The 21 hand joints in body space, at this person's hand size. */
  readonly points: readonly Vec3[];
  /** How far apart the thumb and index tips are, over the hand's length: about 0.1 pinched, 1 or more open. */
  readonly pinch: number;
  /** How bent each finger is, 0 straight to 1 curled. */
  readonly curl: Readonly<Record<keyof typeof FINGERS, number>>;
}

export interface Body {
  readonly t: number;
  readonly joints: Readonly<Record<JointName, JointState>>;
  /** Each bone's orientation in body space: its y axis along the bone, its x axis its hinge or its side. */
  readonly bones: Readonly<Record<BoneName, Quat>>;
  /** Each bone's rotation from its rest orientation, in body space: what turns a character's bone from its rest pose. */
  readonly rotations: Readonly<Record<BoneName, Quat>>;
  /** Each bone's orientation relative to its parent bone's. */
  readonly local: Readonly<Record<BoneName, Quat>>;
  /** Where the middle of the hips is from the camera, in meters (x right, y up, z toward the viewer), when it can be told. */
  readonly root: Vec3 | null;
  readonly hands: { readonly left?: HandState; readonly right?: HandState };
  readonly proportions: Proportions;
  /** Whether a body was seen in this frame at all. */
  readonly seen: boolean;
}

/** From the tracker's world axes (x right, y down, z away) to body space (x right, y up, z toward the camera). */
const toBody = (landmark: Landmark): Vec3 => v(landmark.x, -landmark.y, -landmark.z);

/** The rest pose's bone frames, which the rotations are measured from. */
const REST = restPose();

/** The measurements calibration learns, and which landmarks each is taken between. */
type Measure = keyof Proportions;

/**
 * The bones' frames from where the joints are, each twisted by a hint: the line across the hips or the shoulders for
 * the torso, the hinge of the elbow or the knee for the limbs (the line across the shoulders or hips when the limb is
 * straight and the hinge can't be seen), and the line across the knuckles for the forearm and hand.
 */
export interface FrameHints {
  /** The line from the right ear to the left. */
  readonly headLeft?: Vec3;
  /** Each hand's line across the knuckles, from the little finger's to the index's. */
  readonly palmAcross?: { readonly left?: Vec3; readonly right?: Vec3 };
  /** Limbs whose lower part wasn't seen, so their bend says nothing about their twist. */
  readonly unbent?: ReadonlySet<"leftArm" | "rightArm" | "leftLeg" | "rightLeg">;
}

export const boneFrames = (j: Joints, hints: FrameHints = {}): Record<BoneName, Quat> => {
  const hipsLeft = normalize(sub(j.leftHip, j.rightHip), v(1, 0, 0));
  const shouldersLeft = normalize(sub(j.leftShoulder, j.rightShoulder), hipsLeft);
  const torsoUp = normalize(sub(j.neck, j.hips));
  const forward = normalize(cross(shouldersLeft, torsoUp), v(0, 0, 1));
  const hinge = (vecA: Vec3, vecB: Vec3, fallback: Vec3): Vec3 => {
    const h = cross(normalize(vecA), normalize(vecB));
    // Under about 20° of bend the hinge is mostly noise: lean on the fallback.
    const w = Math.min(1, length(h) / Math.sin((20 * Math.PI) / 180));
    return normalize(add(scale(fallback, 1 - w), scale(normalize(h, fallback), w)), fallback);
  };
  const arm = (side: "left" | "right") => {
    const sideS = side === "left" ? "left" : "right";
    const upper = sub(j[`${sideS}Elbow`], j[`${sideS}Shoulder`]);
    const fore = sub(j[`${sideS}Wrist`], j[`${sideS}Elbow`]);
    const hand = sub(j[`${sideS}HandTip`], j[`${sideS}Wrist`]);
    // A straight arm's twist shows only in its hand: the elbow's axis is square to the forearm and the knuckles' line.
    // With no hand seen, it bends as an elbow would: around the axis square to it and to the way the chest faces.
    const palm = hints.palmAcross?.[side];
    const byPalm = palm ? cross(normalize(fore), palm) : null;
    const straight =
      byPalm && length(byPalm) > 0.3
        ? normalize(byPalm)
        : normalize(cross(normalize(upper), forward), side === "left" ? v(0, -1, 0) : v(0, 1, 0));
    const h = hints.unbent?.has(`${side}Arm`) ? straight : hinge(upper, fore, straight);
    // The palm's line across the knuckles, or as the forearm would be with no twist.
    const across = hints.palmAcross?.[side] ?? normalize(cross(h, normalize(fore)), v(0, 0, 1));
    return { upper: frame(upper, h), fore: frame(fore, across), hand: frame(hand, across) };
  };
  const leg = (side: "left" | "right") => {
    const sideS = side;
    const thigh = sub(j[`${sideS}Knee`], j[`${sideS}Hip`]);
    const shin = sub(j[`${sideS}Ankle`], j[`${sideS}Knee`]);
    const foot = sub(j[`${sideS}Toe`], j[`${sideS}Ankle`]);
    // A knee bends only one way: one that seems bent the other (a straight leg measured a little past straight) is straight.
    const bent = cross(normalize(thigh), normalize(shin));
    const h =
      hints.unbent?.has(`${side}Leg`) || dot(bent, hipsLeft) < 0
        ? hipsLeft
        : hinge(thigh, shin, hipsLeft);
    return { thigh: frame(thigh, h), shin: frame(shin, h), foot: frame(foot, h) };
  };
  const quatL = arm("left");
  const quatR = arm("right");
  const quatLl = leg("left");
  const quatRl = leg("right");
  return {
    hips: frame(sub(j.spine, j.hips), hipsLeft),
    spine: frame(sub(j.chest, j.spine), normalize(add(hipsLeft, shouldersLeft), hipsLeft)),
    chest: frame(sub(j.neck, j.chest), shouldersLeft),
    neck: frame(sub(j.head, j.neck), hints.headLeft ?? shouldersLeft),
    leftUpperArm: quatL.upper,
    leftForearm: quatL.fore,
    leftHand: quatL.hand,
    rightUpperArm: quatR.upper,
    rightForearm: quatR.fore,
    rightHand: quatR.hand,
    leftThigh: quatLl.thigh,
    leftShin: quatLl.shin,
    leftFoot: quatLl.foot,
    rightThigh: quatRl.thigh,
    rightShin: quatRl.shin,
    rightFoot: quatRl.foot,
  };
};

/** How far above the lower ankle an ankle is taken as lifted off the floor, in meters. */
const FOOT_LIFTED = 0.08;

/** The rest pose's frames. */
export const REST_FRAMES = boneFrames(REST);

/** Where each bone most likely points while it isn't seen, for a setup: arms hanging, legs standing or seated. */
const likelyDirection = (bone: BoneName, setup: Setup): Vec3 | null => {
  const seated = setup.stance === "seated";
  switch (bone) {
    case "leftUpperArm":
      return normalize(v(0.15, -1, 0.05));
    case "rightUpperArm":
      return normalize(v(-0.15, -1, 0.05));
    case "leftForearm":
    case "rightForearm":
      return normalize(v(0, -1, 0.25));
    case "leftHand":
    case "rightHand":
      return normalize(v(0, -1, 0.15));
    case "leftThigh":
    case "rightThigh":
      return seated ? normalize(v(0, -0.15, 1)) : v(0, -1, 0);
    case "leftShin":
    case "rightShin":
      return v(0, -1, 0);
    case "leftFoot":
    case "rightFoot":
      return normalize(v(0, -0.3, 1));
    default:
      return null;
  }
};

/** Fits each frame's landmarks to the skeleton, frame after frame, keeping what it learns about the person. */
export class Solver {
  readonly setup: Setup;

  private readonly visible: number;

  private readonly hold: number;

  private readonly calibrating: boolean;

  private readonly base: Proportions;

  private readonly measured = new Map<Measure, number[]>();

  private readonly poseFilter: PointsFilter | null;

  private readonly imageFilter: PointsFilter | null;

  private readonly lift: boolean;

  private readonly floor: boolean;

  private readonly correction: Correction | undefined;

  private readonly rootFilter: PointsFilter | null;

  private readonly handFilters: { left: PointsFilter | null; right: PointsFilter | null };

  /** Each bone's last direction and when it was last seen. */
  private readonly last = new Map<BoneName, { dir: Vec3; t: number; seen: boolean }>();

  private cached: Proportions;

  constructor(options: SolveOptions) {
    this.setup = SETUPS[options.setup];
    this.visible = options.visible ?? 0.5;
    this.hold = options.hold ?? 400;
    this.calibrating = options.calibrate ?? true;
    this.base = proportionsFor(options.height);
    this.cached = this.base;
    const config = options.filter === false ? null : (options.filter ?? FILTER_DEFAULTS);
    this.poseFilter = config && new PointsFilter(config);
    this.imageFilter = config && new PointsFilter(config);
    this.lift = options.lift ?? true;
    this.floor =
      (options.floor ?? true) && this.setup.ground === "floor" && this.setup.stance === "standing";
    this.correction = options.correction;
    this.rootFilter = config && new PointsFilter(config);
    this.handFilters = {
      left: config && new PointsFilter(config),
      right: config && new PointsFilter(config),
    };
  }

  /** The person's proportions as learned so far: measured where enough was seen, the rest scaled to match. */
  get proportions(): Proportions {
    return this.cached;
  }

  reset(): void {
    this.poseFilter?.reset();
    this.imageFilter?.reset();
    this.rootFilter?.reset();
    this.handFilters.left?.reset();
    this.handFilters.right?.reset();
    this.last.clear();
  }

  private measure(key: Measure, value: number): void {
    if (!this.calibrating || !(value > 0.01)) {
      return;
    }
    let list = this.measured.get(key);
    if (!list) {
      this.measured.set(key, (list = []));
    }
    list.push(value);
    if (list.length > 600) {
      list.shift();
    }
  }

  private updateProportions(): void {
    const known: Partial<Record<Measure, number>> = {};
    const ratios: number[] = [];
    for (const [key, list] of this.measured) {
      if (list.length < 10) {
        continue;
      }
      known[key] = median(list);
      ratios.push(known[key] / this.base[key]);
    }
    const k = ratios.length ? median(ratios) : 1;
    const out = {} as Record<Measure, number>;
    for (const key of Object.keys(this.base) as Measure[]) {
      out[key] = known[key] ?? this.base[key] * k;
    }
    this.cached = out;
  }

  /** The body in one frame. Frames are expected in order of time. */
  solve(frame: Frame, camera: CameraInfo): Body {
    const t = frame.t;
    const vis = this.visible;
    const tracked =
      frame.pose && this.correction
        ? this.correction.apply(frame.pose.image, frame.pose.world, camera, this.visible)
        : frame.pose?.world;
    const world = tracked
      ? this.poseFilter
        ? this.poseFilter.next(tracked.map(toBody), t)
        : tracked.map(toBody)
      : null;
    const seenAt = (i: number): number => frame.pose?.world[i]?.visibility ?? (frame.pose ? 1 : 0);
    const WIDTH = (i: number): Vec3 => nth(world!, i);
    const both = (valueA: number, valueB: number): number =>
      Math.min(seenAt(valueA), seenAt(valueB));

    // Calibrate: lengths measured between landmarks seen clearly.
    if (world) {
      const sure = Math.max(vis, 0.8);
      const vecM = (key: Measure, vecA: Vec3, vecB: Vec3, value: number) =>
        value >= sure && this.measure(key, distance(vecA, vecB));
      vecM(
        "shoulderWidth",
        WIDTH(P.leftShoulder),
        WIDTH(P.rightShoulder),
        both(P.leftShoulder, P.rightShoulder),
      );
      vecM("hipWidth", WIDTH(P.leftHip), WIDTH(P.rightHip), both(P.leftHip, P.rightHip));
      const vecHc = mid(WIDTH(P.leftHip), WIDTH(P.rightHip));
      const vecSc = mid(WIDTH(P.leftShoulder), WIDTH(P.rightShoulder));
      vecM(
        "torso",
        vecHc,
        vecSc,
        Math.min(both(P.leftHip, P.rightHip), both(P.leftShoulder, P.rightShoulder)),
      );
      vecM(
        "neck",
        vecSc,
        mid(WIDTH(P.leftEar), WIDTH(P.rightEar)),
        Math.min(both(P.leftShoulder, P.rightShoulder), both(P.leftEar, P.rightEar)),
      );
      for (const side6 of ["left", "right"] as const) {
        const LENGTH3 = (n: string) => P[`${side6}${n}` as keyof typeof P];
        vecM(
          "upperArm",
          WIDTH(LENGTH3("Shoulder")),
          WIDTH(LENGTH3("Elbow")),
          both(LENGTH3("Shoulder"), LENGTH3("Elbow")),
        );
        vecM(
          "forearm",
          WIDTH(LENGTH3("Elbow")),
          WIDTH(LENGTH3("Wrist")),
          both(LENGTH3("Elbow"), LENGTH3("Wrist")),
        );
        vecM(
          "thigh",
          WIDTH(LENGTH3("Hip")),
          WIDTH(LENGTH3("Knee")),
          both(LENGTH3("Hip"), LENGTH3("Knee")),
        );
        vecM(
          "shin",
          WIDTH(LENGTH3("Knee")),
          WIDTH(LENGTH3("Ankle")),
          both(LENGTH3("Knee"), LENGTH3("Ankle")),
        );
        vecM(
          "foot",
          WIDTH(LENGTH3("Ankle")),
          WIDTH(LENGTH3("FootIndex")),
          both(LENGTH3("Ankle"), LENGTH3("FootIndex")),
        );
      }
    }
    // Hands: matched to the body's wrists in the image, their size measured from their own metric points.
    const hands = this.matchHands(frame);
    for (const h of Object.values(hands)) {
      if (h && h.score > 0.6) {
        this.measure(
          "hand",
          distance(toBody(nth(h.world, H.wrist)), toBody(nth(h.world, H.middleMcp))),
        );
      }
    }
    this.updateProportions();
    const proportions = this.cached;

    // Each bone's direction: seen, held a moment, or eased to where it likely is.
    const dirs = {} as Record<BoneName, { dir: Vec3; source: JointSource; confidence: number }>;
    const observe = (
      bone: BoneName,
      from: () => Vec3,
      to: () => Vec3,
      confidence: number,
    ): void => {
      const prev = this.last.get(bone);
      if (world && confidence >= vis) {
        const dir = normalize(sub(to(), from()), prev?.dir ?? v(0, 1, 0));
        this.last.set(bone, { dir, t, seen: true });
        dirs[bone] = { dir, source: "seen", confidence };
        return;
      }
      const likely =
        likelyDirection(bone, this.setup) ??
        prev?.dir ??
        normalize(sub(REST[BONES[bone][1]], REST[BONES[bone][0]]));
      if (!prev) {
        dirs[bone] = { dir: likely, source: "assumed", confidence: 0 };
        return;
      }
      const since = t - prev.t;
      if (since <= this.hold) {
        dirs[bone] = { dir: prev.dir, source: "held", confidence: 0.5 * (1 - since / this.hold) };
        return;
      }
      // Ease toward the likely direction over about a second, so a part that leaves the frame doesn't snap.
      const k = Math.min(1, (since - this.hold) / 1000);
      const dir = normalize(lerp(prev.dir, likely, k * 0.15), likely);
      this.last.set(bone, { dir, t: prev.t, seen: false });
      dirs[bone] = { dir, source: k >= 1 ? "assumed" : "held", confidence: 0 };
    };
    const hipsC = () => mid(WIDTH(P.leftHip), WIDTH(P.rightHip));
    const shouldersC = () => mid(WIDTH(P.leftShoulder), WIDTH(P.rightShoulder));
    const torsoSeen = world
      ? Math.min(both(P.leftHip, P.rightHip), both(P.leftShoulder, P.rightShoulder))
      : 0;
    observe("hips", hipsC, shouldersC, torsoSeen);
    dirs.spine = dirs.hips;
    dirs.chest = dirs.hips;
    observe(
      "neck",
      shouldersC,
      () => mid(WIDTH(P.leftEar), WIDTH(P.rightEar)),
      world ? Math.min(both(P.leftShoulder, P.rightShoulder), both(P.leftEar, P.rightEar)) : 0,
    );
    for (const side5 of ["left", "right"] as const) {
      const LENGTH2 = (n: string) => P[`${side5}${n}` as keyof typeof P];
      observe(
        `${side5}UpperArm`,
        () => WIDTH(LENGTH2("Shoulder")),
        () => WIDTH(LENGTH2("Elbow")),
        both(LENGTH2("Shoulder"), LENGTH2("Elbow")),
      );
      observe(
        `${side5}Forearm`,
        () => WIDTH(LENGTH2("Elbow")),
        () => WIDTH(LENGTH2("Wrist")),
        both(LENGTH2("Elbow"), LENGTH2("Wrist")),
      );
      const hand = hands[side5];
      if (hand) {
        // The hand's own points say where it points far better than the body's few hand landmarks.
        const halfWidthHw = hand.world.map(toBody);
        observe(
          `${side5}Hand`,
          () => nth(halfWidthHw, H.wrist),
          () => nth(halfWidthHw, H.middleMcp),
          hand.score,
        );
      } else {
        observe(
          `${side5}Hand`,
          () => WIDTH(LENGTH2("Wrist")),
          () => mid(WIDTH(LENGTH2("Index")), WIDTH(LENGTH2("Pinky"))),
          Math.min(seenAt(LENGTH2("Wrist")), seenAt(LENGTH2("Index")), seenAt(LENGTH2("Pinky"))),
        );
      }
      observe(
        `${side5}Thigh`,
        () => WIDTH(LENGTH2("Hip")),
        () => WIDTH(LENGTH2("Knee")),
        both(LENGTH2("Hip"), LENGTH2("Knee")),
      );
      observe(
        `${side5}Shin`,
        () => WIDTH(LENGTH2("Knee")),
        () => WIDTH(LENGTH2("Ankle")),
        both(LENGTH2("Knee"), LENGTH2("Ankle")),
      );
      observe(
        `${side5}Foot`,
        () => WIDTH(LENGTH2("Ankle")),
        () => WIDTH(LENGTH2("FootIndex")),
        both(LENGTH2("Ankle"), LENGTH2("FootIndex")),
      );
    }

    // The lines across the hips and the shoulders, which place the hip and shoulder joints.
    const across = (
      valueA: number,
      valueB: number,
      key: "hipsAcross" | "shouldersAcross",
      fallback: Vec3,
    ): Vec3 => {
      const prev = this.acrossLast[key];
      if (world && both(valueA, valueB) >= vis) {
        return (this.acrossLast[key] = normalize(sub(WIDTH(valueA), WIDTH(valueB)), fallback));
      }
      return prev ?? fallback;
    };
    const hipsLeft = across(P.leftHip, P.rightHip, "hipsAcross", v(1, 0, 0));
    const shouldersLeft = across(P.leftShoulder, P.rightShoulder, "shouldersAcross", hipsLeft);

    // Forward kinematics at this person's proportions.
    const j = {} as Record<JointName, Vec3>;
    const vecGo = (from: Vec3, bone: BoneName): Vec3 =>
      add(from, scale(dirs[bone].dir, boneLength(proportions, bone)));
    const forward = (): void => {
      j.hips = v(0, 0, 0);
      j.spine = vecGo(j.hips, "hips");
      j.chest = vecGo(j.spine, "spine");
      j.neck = vecGo(j.chest, "chest");
      j.head = vecGo(j.neck, "neck");
      for (const side of ["left", "right"] as const) {
        const sign = side === "left" ? 1 : -1;
        j[`${side}Shoulder`] = add(
          j.neck,
          scale(shouldersLeft, (sign * proportions.shoulderWidth) / 2),
        );
        j[`${side}Elbow`] = vecGo(j[`${side}Shoulder`], `${side}UpperArm`);
        j[`${side}Wrist`] = vecGo(j[`${side}Elbow`], `${side}Forearm`);
        j[`${side}HandTip`] = vecGo(j[`${side}Wrist`], `${side}Hand`);
        j[`${side}Hip`] = add(j.hips, scale(hipsLeft, (sign * proportions.hipWidth) / 2));
        j[`${side}Knee`] = vecGo(j[`${side}Hip`], `${side}Thigh`);
        j[`${side}Ankle`] = vecGo(j[`${side}Knee`], `${side}Shin`);
        j[`${side}Toe`] = vecGo(j[`${side}Ankle`], `${side}Foot`);
      }
    };
    forward();

    // Where the body stands from the camera: the move that lays its points over where the image saw them.
    let root: Vec3 | null = null;
    if (world && frame.pose) {
      const vecRR = placeRoot(frame.pose.image, world, camera, this.setup, vis, tracked);
      root = vecRR && this.rootFilter ? nth(this.rootFilter.next([vecRR], t), 0) : vecRR;
    }

    // Depth from the image: each seen bone, nearest the hips first, laid along the ray to where its far end was seen.
    if (this.lift && root && frame.pose) {
      const fov = ((camera.fov ?? this.setup.fov) * Math.PI) / 180;
      const focalX = 0.5 / Math.tan(fov / 2);
      const aspect = camera.height / camera.width;
      const raw = frame.pose.image.map((landmark) => v(landmark.x, landmark.y, 0));
      const img = this.imageFilter ? this.imageFilter.next(raw, t) : raw;
      // A bone's near end is where the image saw it, at the depth the body was placed; its far end is on the ray through
      // where the image saw that, at the bone's length. Both ends from the image, so where the body was placed matters
      // only for its distance, and the camera's perspective is kept.
      const ray = (vec: Vec3): Vec3 =>
        v((vec.x - 0.5) / focalX, (-(vec.y - 0.5) * aspect) / focalX, -1);
      const lift = (bone: BoneName, near: Vec3, vecA: Vec3, vecB: Vec3, length: number): void => {
        const vecD = dirs[bone];
        if (vecD.source !== "seen") {
          return;
        }
        const depth = -(root.z + near.z);
        if (!(depth > 0.05)) {
          return;
        }
        const n = scale(ray(vecA), depth);
        const vecR = normalize(ray(vecB));
        const along = dot(vecR, n);
        const disc = along * along - dot(n, n) + length * length;
        const ends = disc <= 0 ? [along] : [along - Math.sqrt(disc), along + Math.sqrt(disc)];
        // The tracker's depth chooses between the two places that fit: toward the camera or away.
        let lifted = vecD.dir;
        let score = Infinity;
        for (const k of ends) {
          const dir = normalize(sub(scale(vecR, k), n), vecD.dir);
          if (Math.abs(dir.z - vecD.dir.z) < score) {
            score = Math.abs(dir.z - vecD.dir.z);
            lifted = dir;
          }
        }
        // Length tells depth well for a bone pointing at the camera and badly for one lying across the image, where a
        // little error in its length is a large error in its angle: there the tracker's own depth counts for more. The
        // direction across the image is the image's either way.
        const across = Math.hypot(lifted.x, lifted.y);
        const value = Math.max(0, 1 - across);
        const z = lifted.z * value + vecD.dir.z * (1 - value);
        const k = Math.sqrt(Math.max(0, 1 - z * z)) / (across || 1e-9);
        const best = normalize(v(lifted.x * k, lifted.y * k, z), lifted);
        dirs[bone] = { ...vecD, dir: best };
        this.last.set(bone, { dir: best, t, seen: true });
      };
      const midOf = (valueA: number, valueB: number) => mid(nth(img, valueA), nth(img, valueB));
      lift(
        "hips",
        j.hips,
        midOf(P.leftHip, P.rightHip),
        midOf(P.leftShoulder, P.rightShoulder),
        proportions.torso,
      );
      dirs.spine = dirs.hips;
      dirs.chest = dirs.hips;
      forward();
      for (const side4 of ["left", "right"] as const) {
        const LENGTHL = (n: string) => nth(img, P[`${side4}${n}` as keyof typeof P]);
        lift(
          `${side4}UpperArm`,
          j[`${side4}Shoulder`],
          LENGTHL("Shoulder"),
          LENGTHL("Elbow"),
          boneLength(proportions, `${side4}UpperArm`),
        );
        lift(
          `${side4}Thigh`,
          j[`${side4}Hip`],
          LENGTHL("Hip"),
          LENGTHL("Knee"),
          boneLength(proportions, `${side4}Thigh`),
        );
      }
      forward();
      for (const side3 of ["left", "right"] as const) {
        const LENGTH = (n: string) => nth(img, P[`${side3}${n}` as keyof typeof P]);
        lift(
          `${side3}Forearm`,
          j[`${side3}Elbow`],
          LENGTH("Elbow"),
          LENGTH("Wrist"),
          boneLength(proportions, `${side3}Forearm`),
        );
        lift(
          `${side3}Shin`,
          j[`${side3}Knee`],
          LENGTH("Knee"),
          LENGTH("Ankle"),
          boneLength(proportions, `${side3}Shin`),
        );
      }
      forward();
    }

    // Planted feet: on a floor, a foot as low as the lower one lies flat, as in the rest pose, pointing where it was seen to.
    if (this.floor) {
      const low = Math.min(j.leftAnkle.y, j.rightAnkle.y);
      const pitch = normalize(sub(REST.leftToe, REST.leftAnkle));
      let moved = false;
      for (const side2 of ["left", "right"] as const) {
        const vecDD = dirs[`${side2}Foot`];
        if (vecDD.source !== "seen" || j[`${side2}Ankle`].y > low + FOOT_LIFTED) {
          continue;
        }
        const heel = WIDTH(P[`${side2}Heel`]);
        const tip = WIDTH(P[`${side2}FootIndex`]);
        const sole = sub(tip, heel);
        const heading = normalize(
          v(sole.x, 0, sole.z),
          normalize(v(vecDD.dir.x, 0, vecDD.dir.z), v(0, 0, 1)),
        );
        const k = Math.hypot(pitch.x, pitch.z);
        const dir = v(heading.x * k, pitch.y, heading.z * k);
        dirs[`${side2}Foot`] = { ...vecDD, dir };
        this.last.set(`${side2}Foot`, { dir, t, seen: true });
        moved = true;
      }
      if (moved) {
        forward();
      }
    }

    // The hands' 21 points, hung from the wrists at this person's hand size.
    const handStates: { left?: HandState; right?: HandState } = {};
    const palmAcross: { left?: Vec3; right?: Vec3 } = {};
    for (const sideS of ["left", "right"] as const) {
      const obs = hands[sideS];
      if (!obs) {
        continue;
      }
      const filter = this.handFilters[sideS];
      const halfWidth = filter ? filter.next(obs.world.map(toBody), t) : obs.world.map(toBody);
      const k =
        proportions.hand /
        (distance(nth(halfWidth, H.wrist), nth(halfWidth, H.middleMcp)) || proportions.hand);
      const points = halfWidth.map((vec) =>
        add(j[`${sideS}Wrist`], scale(sub(vec, nth(halfWidth, H.wrist)), k)),
      );
      palmAcross[sideS] = normalize(
        sub(nth(points, H.indexMcp), nth(points, H.pinkyMcp)),
        v(0, 0, 1),
      );
      // The hand's tip follows its own points, so the hand bone and the hand agree.
      j[`${sideS}HandTip`] = nth(points, H.middleMcp);
      handStates[sideS] = {
        side: sideS,
        points,
        pinch: distance(nth(points, H.thumbTip), nth(points, H.indexTip)) / proportions.hand,
        curl: curls(points),
      };
    }

    const headLeft =
      world && both(P.leftEar, P.rightEar) >= vis
        ? normalize(sub(WIDTH(P.leftEar), WIDTH(P.rightEar)), shouldersLeft)
        : shouldersLeft;
    const unbent = new Set<"leftArm" | "rightArm" | "leftLeg" | "rightLeg">();
    for (const side of ["left", "right"] as const) {
      if (dirs[`${side}UpperArm`].source === "seen" && dirs[`${side}Forearm`].source !== "seen") {
        unbent.add(`${side}Arm`);
      }
      if (dirs[`${side}Thigh`].source === "seen" && dirs[`${side}Shin`].source !== "seen") {
        unbent.add(`${side}Leg`);
      }
    }
    const bones = boneFrames(j, { headLeft, palmAcross, unbent });
    const rotations = {} as Record<BoneName, Quat>;
    const local = {} as Record<BoneName, Quat>;
    for (const bone3 of BONE_NAMES) {
      rotations[bone3] = qmul(bones[bone3], conjugate(REST_FRAMES[bone3]));
      const parent = BONE_PARENT[bone3];
      local[bone3] = parent ? qmul(conjugate(bones[parent]), bones[bone3]) : bones[bone3];
    }

    // Each joint's confidence: its bone's, and the hips' and the torso's from the torso.
    const joints = {} as Record<JointName, JointState>;
    const jointBone: Partial<Record<JointName, BoneName>> = {};
    for (const bone2 of BONE_NAMES) {
      jointBone[BONES[bone2][1]] = bone2;
    }
    for (const name of JOINTS) {
      const boneB = jointBone[name] ?? (name.endsWith("Shoulder") ? "chest" : "hips");
      const vecD = dirs[boneB];
      joints[name] = { p: j[name], confidence: vecD.confidence, source: vecD.source };
    }

    return {
      t,
      joints,
      bones,
      rotations,
      local,
      root,
      hands: handStates,
      proportions: proportions,
      seen: !!world,
    };
  }

  private acrossLast: { hipsAcross?: Vec3; shouldersAcross?: Vec3 } = {};

  /** Which observed hand is which of the person's: by which of the body's wrists it is nearest in the image. */
  private matchHands(frame: Frame): { left?: HandObservation; right?: HandObservation } {
    const out: { left?: HandObservation; right?: HandObservation } = {};
    const img = frame.pose?.image;
    for (const h of frame.hands) {
      let side = h.side;
      if (img) {
        const w = nth(h.image, H.wrist);
        const valueDl = Math.hypot(w.x - nth(img, P.leftWrist).x, w.y - nth(img, P.leftWrist).y);
        const valueDr = Math.hypot(w.x - nth(img, P.rightWrist).x, w.y - nth(img, P.rightWrist).y);
        if (Math.min(valueDl, valueDr) < 0.15) {
          side = valueDl < valueDr ? "left" : "right";
        }
      }
      if (!side) {
        continue;
      }
      const taken = out[side];
      if (!taken || taken.score < h.score) {
        out[side] = h;
      }
    }
    return out;
  }
}

/** How bent each finger is, from the angles at its joints: 0 straight, 1 fully curled. */
const curls = (points: readonly Vec3[]): HandState["curl"] => {
  const out = {} as Record<keyof typeof FINGERS, number>;
  for (const [name, chain] of Object.entries(FINGERS) as [
    keyof typeof FINGERS,
    readonly number[],
  ][]) {
    const pts = [nth(points, H.wrist), ...chain.map((i) => nth(points, i))];
    let bend = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      const vecA = normalize(sub(nth(pts, i), nth(pts, i - 1)));
      const vecB = normalize(sub(nth(pts, i + 1), nth(pts, i)));
      bend += Math.acos(Math.max(-1, Math.min(1, dot(vecA, vecB))));
    }
    // A fist bends a finger about 250° along its joints; the thumb, less.
    out[name] = Math.min(1, bend / ((name === "thumb" ? 150 : 250) * (Math.PI / 180)));
  }
  return out;
};

/**
 * Where the middle of the hips is from the camera: the translation that best lays the body's points (in meters around
 * the hips) over where the image saw them, through a pinhole camera of the given field of view. A least-squares solve
 * of the projection equations, linear in the translation.
 */
export const placeRoot = (
  image: readonly Landmark[],
  body: readonly Vec3[],
  camera: CameraInfo,
  setup: Setup,
  visible = 0.5,
  raw?: readonly Landmark[],
): Vec3 | null => {
  const fov = ((camera.fov ?? setup.fov) * Math.PI) / 180;
  const focalX = 0.5 / Math.tan(fov / 2);
  const aspect = camera.height / camera.width;
  // Normal equations, A^T A x = A^T b, built a row at a time.
  const valuesM = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const valuesR = [0, 0, 0];
  let rows = 0;
  const row = (valueA0: number, valueA1: number, valueA2: number, valueB: number) => {
    const values = [valueA0, valueA1, valueA2];
    for (let i = 0; i < 3; i++) {
      valuesR[i]! += nth(values, i) * valueB;
      for (let k = 0; k < 3; k++) {
        valuesM[i * 3 + k]! += nth(values, i) * nth(values, k);
      }
    }
    rows++;
  };
  for (let i = 0; i < Math.min(image.length, body.length); i++) {
    if ((raw?.[i]?.visibility ?? nth(image, i).visibility ?? 1) < visible) {
      continue;
    }
    const JOINTS = nth(body, i);
    const valueU = nth(image, i).x - 0.5;
    const valueA = (nth(image, i).y - 0.5) * aspect;
    row(focalX, 0, valueU, -valueU * JOINTS.z - focalX * JOINTS.x);
    row(0, focalX, -valueA, valueA * JOINTS.z - focalX * JOINTS.y);
  }
  if (rows < 6) {
    return null;
  }
  const vec = solve3(valuesM, valuesR);
  return vec && vec.z < -0.05 ? vec : null;
};

const solve3 = (valuesM: number[], valuesB: number[]): Vec3 | null => {
  const [valueA, valueB1, valueC, valueD, valueE, valueF, valueG, h, i] = valuesM as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const det =
    valueA * (valueE * i - valueF * h) -
    valueB1 * (valueD * i - valueF * valueG) +
    valueC * (valueD * h - valueE * valueG);
  if (Math.abs(det) < 1e-12) {
    return null;
  }
  const inv = [
    valueE * i - valueF * h,
    valueC * h - valueB1 * i,
    valueB1 * valueF - valueC * valueE,
    valueF * valueG - valueD * i,
    valueA * i - valueC * valueG,
    valueC * valueD - valueA * valueF,
    valueD * h - valueE * valueG,
    valueB1 * valueG - valueA * h,
    valueA * valueE - valueB1 * valueD,
  ];
  const x = (k: number) =>
    (nth(inv, k * 3) * nth(valuesB, 0) +
      nth(inv, k * 3 + 1) * nth(valuesB, 1) +
      nth(inv, k * 3 + 2) * nth(valuesB, 2)) /
    det;
  return v(x(0), x(1), x(2));
};

/** Every frame of a take through a fresh solver. */
export const solveTake = (take: Take, options: Partial<SolveOptions> = {}): Body[] => {
  const solver = new Solver({ setup: take.setup, ...options });
  return take.frames.map((frame) => solver.solve(frame, take.camera));
};
