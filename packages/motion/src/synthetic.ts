// Takes made up from scripted movements: a known body moved by a script, seen through a pinhole camera, with the
// tracker's noise, its misses and parts leaving the frame. They are what the solver is tested against, since for them
// the truth is known, and they let the playground show something before a camera is on. The scripts themselves are in
// scripts.ts and the hands in synth-hand.ts.
import { H, P } from "./landmarks";
import type { Landmark } from "./landmarks";
import { boneLength, proportionsFor, restPose } from "./skeleton";
import type { BoneName, JointName, Joints, Proportions } from "./skeleton";
import { SETUPS } from "./setups";
import type { Setup, SetupId } from "./setups";
import { boneFrames } from "./solve";
import type { Frame, HandObservation, Take } from "./take";
import { add, axisAngle, cross, normalize, rotate, scale, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";
import { nth } from "./nth";
import { random } from "./seeded";
import type { Seeded } from "./seeded";
import { handPoints } from "./synth-hand";

export { handPoints };

export type { HandPlace, HandShape } from "./synth-hand";

/** What a script says the body does at a moment. */
export interface ScriptPose {
  /** Bone directions in body space; bones left out keep their rest direction. */
  readonly dirs: Partial<Record<BoneName, Vec3>>;
  /** How curled each hand is, 0 open to 1 a fist, and how far its thumb and index tips are pinched together, 0 to 1. */
  readonly grip?: { readonly left?: number; readonly right?: number };
  readonly pinch?: { readonly left?: number; readonly right?: number };
  /** Where the hips are from the camera, in meters; the setup's distance straight ahead if left out. */
  readonly root?: Vec3;
  /** A turn of the whole body about the vertical, in radians, positive turning its left toward the camera. */
  readonly turn?: number;
  /** Pose landmarks the tracker misses this moment, hidden by something, by index. */
  readonly hidden?: readonly number[];
}

export interface Script {
  readonly name: string;
  readonly setup: SetupId;
  readonly seconds: number;
  readonly notes: string;
  readonly at: (t: number) => ScriptPose;
}

export interface SynthOptions {
  readonly fps?: number;
  /** The tracker's noise: in meters on its world points, and in widths of the image on its image points. */
  readonly worldNoise?: number;
  readonly imageNoise?: number;
  readonly seed?: number;
  readonly height?: number;
  readonly camera?: { readonly width: number; readonly height: number; readonly fov?: number };
  /** Plays the script under another setup than its own: its camera's field of view and distance. */
  readonly setup?: SetupId;
}

export interface Synth {
  readonly take: Take;
  /** The body as it really was, frame by frame: its joints in body space and its bones' frames. */
  readonly truth: readonly {
    readonly joints: Joints;
    readonly bones: Record<BoneName, Quat>;
    readonly root: Vec3;
    /** Each hand's 21 points in body space. */
    readonly hands: { readonly left: readonly Vec3[]; readonly right: readonly Vec3[] };
  }[];
  readonly proportions: Proportions;
}

/** Joints from bone directions at given proportions, the same forward kinematics the solver uses. */
export const posed = (
  proportions: Proportions,
  dirs: Partial<Record<BoneName, Vec3>>,
  turn = 0,
): Joints => {
  const rest = restPose(proportions);
  const turnQ = axisAngle(v(0, 1, 0), turn);
  const j = {} as Record<JointName, Vec3>;
  // The joint `to` is `from` moved along the bone, in its scripted direction or its rest one.
  const place = (bone: BoneName, from: JointName, to: JointName) => {
    const direction = rotate(turnQ, normalize(dirs[bone] ?? sub(rest[to], rest[from])));
    j[to] = add(j[from], scale(direction, boneLength(proportions, bone)));
  };
  j.hips = v(0, 0, 0);
  place("hips", "hips", "spine");
  place("spine", "spine", "chest");
  place("chest", "chest", "neck");
  place("neck", "neck", "head");
  const left = rotate(turnQ, v(1, 0, 0));
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    j[`${side}Shoulder`] = add(j.neck, scale(left, (sign * proportions.shoulderWidth) / 2));
    place(`${side}UpperArm`, `${side}Shoulder`, `${side}Elbow`);
    place(`${side}Forearm`, `${side}Elbow`, `${side}Wrist`);
    place(`${side}Hand`, `${side}Wrist`, `${side}HandTip`);
    j[`${side}Hip`] = add(j.hips, scale(left, (sign * proportions.hipWidth) / 2));
    place(`${side}Thigh`, `${side}Hip`, `${side}Knee`);
    place(`${side}Shin`, `${side}Knee`, `${side}Ankle`);
    place(`${side}Foot`, `${side}Ankle`, `${side}Toe`);
  }
  return j;
};

/** The face's landmarks: forward, up and toward the body's left of the head, in meters. */
const FACE: readonly [number, readonly [number, number, number]][] = [
  [P.nose, [0.1, -0.01, 0]],
  [P.leftEyeInner, [0.085, 0.03, 0.015]],
  [P.leftEye, [0.08, 0.03, 0.032]],
  [P.leftEyeOuter, [0.075, 0.03, 0.048]],
  [P.rightEyeInner, [0.085, 0.03, -0.015]],
  [P.rightEye, [0.08, 0.03, -0.032]],
  [P.rightEyeOuter, [0.075, 0.03, -0.048]],
  [P.leftEar, [0, 0, 0.075]],
  [P.rightEar, [0, 0, -0.075]],
  [P.mouthLeft, [0.085, -0.05, 0.025]],
  [P.mouthRight, [0.085, -0.05, -0.025]],
];

type Hands = { left: Vec3[]; right: Vec3[] };

/** One side's arm and leg landmarks. */
const sideLandmarks = (out: Vec3[], j: Joints, hands: Hands) => (side: "left" | "right") => {
  const index = (n: string) => P[`${side}${n}` as keyof typeof P];
  out[index("Shoulder")] = j[`${side}Shoulder`];
  out[index("Elbow")] = j[`${side}Elbow`];
  out[index("Wrist")] = j[`${side}Wrist`];
  out[index("Pinky")] = nth(hands[side], H.pinkyMcp);
  out[index("Index")] = nth(hands[side], H.indexMcp);
  out[index("Thumb")] = nth(hands[side], H.thumbIp);
  out[index("Hip")] = j[`${side}Hip`];
  out[index("Knee")] = j[`${side}Knee`];
  out[index("Ankle")] = j[`${side}Ankle`];
  const foot = normalize(sub(j[`${side}Toe`], j[`${side}Ankle`]));
  out[index("Heel")] = add(j[`${side}Ankle`], add(scale(foot, -0.05), v(0, -0.04, 0)));
  out[index("FootIndex")] = j[`${side}Toe`];
};

/** The body's 33 landmarks from its joints and hands, as a tracker would place them. */
const poseLandmarks = (j: Joints, hands: Hands): Vec3[] => {
  const upward = normalize(sub(j.head, j.neck));
  const left = normalize(sub(j.leftShoulder, j.rightShoulder));
  const fwd = normalize(cross(left, upward));
  const out = new Array<Vec3>(33);
  for (const [index, [ahead, rise, toward]] of FACE) {
    out[index] = add(j.head, add(scale(fwd, ahead), add(scale(upward, rise), scale(left, toward))));
  }
  (["left", "right"] as const).forEach(sideLandmarks(out, j, hands));
  return out;
};

/** A pinhole camera at the origin looking down -z: where a point lands in the image, and whether it is in it. */
interface Camera {
  readonly focalX: number;
  project(vec: Vec3): { x: number; y: number; inside: boolean };
}

const cameraOf = (fov: number, size: { width: number; height: number }): Camera => {
  const focalX = 0.5 / Math.tan((fov * Math.PI) / 360);
  const aspect = size.height / size.width;
  return {
    focalX,
    project: (vec) => {
      const depth = -vec.z;
      const x = 0.5 + (focalX * vec.x) / depth;
      const y = 0.5 + (focalX * -vec.y) / depth / aspect;
      return { x, y, inside: depth > 0.05 && x >= 0 && x <= 1 && y >= 0 && y <= 1 };
    },
  };
};

/** What a frame is seen with: the camera, the noise and the random source it draws from. */
interface Seeing {
  readonly camera: Camera;
  readonly rng: Seeded;
  readonly worldNoise: number;
  readonly imageNoise: number;
}

const noisy = (seeing: Seeing, value: number, spread: number) =>
  value + seeing.rng.gauss() * spread;

/** The body's landmarks as the tracker reports them: a missed point still reported, as trackers do, far off and unlikely. */
const observePose = (seeing: Seeing, body: { points: Vec3[]; root: Vec3; hidden: Set<number> }) => {
  const image: Landmark[] = [];
  const world: Landmark[] = [];
  const { rng, imageNoise, worldNoise } = seeing;
  body.points.forEach((vec, k) => {
    const at = seeing.camera.project(add(vec, body.root));
    const seen = at.inside && !body.hidden.has(k);
    const off = seen ? 1 : 12;
    const x = noisy(seeing, at.x, imageNoise * off);
    const y = noisy(seeing, at.y, imageNoise * off);
    const visibility = seen ? 0.95 + rng.next() * 0.04 : 0.05 + rng.next() * 0.2;
    image.push({ x, y, z: -vec.z * seeing.camera.focalX * 0.5, visibility });
    world.push({
      x: noisy(seeing, vec.x, worldNoise * off),
      y: noisy(seeing, -vec.y, worldNoise * off),
      z: noisy(seeing, -vec.z, worldNoise * off),
      visibility,
    });
  });
  return { image, world };
};

/** A hand as the hand tracker reports it: image points, and world points about the hand's center. */
const observeHand = (
  seeing: Seeing,
  side: "left" | "right",
  hand: { points: Vec3[]; root: Vec3 },
): HandObservation => {
  const { points, root } = hand;
  const center = scale(
    points.reduce((sum, vec) => add(sum, vec), v(0, 0, 0)),
    1 / points.length,
  );
  const spread = seeing.worldNoise * 0.3;
  return {
    side,
    score: 0.95,
    image: points.map((vec) => {
      const projected = seeing.camera.project(add(vec, root));
      return {
        x: noisy(seeing, projected.x, seeing.imageNoise * 0.5),
        y: noisy(seeing, projected.y, seeing.imageNoise * 0.5),
        z: 0,
      };
    }),
    world: points.map((vec) => {
      const offset = sub(vec, center);
      return {
        x: noisy(seeing, offset.x, spread),
        y: noisy(seeing, -offset.y, spread),
        z: noisy(seeing, -offset.z, spread),
      };
    }),
  };
};

/** The hands the tracker finds: those whose wrist is in the image and not hidden. */
const observeHands = (seeing: Seeing, pose: Posed, hidden: Set<number>): HandObservation[] =>
  (["left", "right"] as const).flatMap((side) => {
    const wrist = side === "left" ? P.leftWrist : P.rightWrist;
    const at = seeing.camera.project(add(pose.joints[`${side}Wrist`], pose.root));
    if (!at.inside || hidden.has(wrist)) {
      return [];
    }
    return [observeHand(seeing, side, { points: pose.hands[side], root: pose.root })];
  });

/** Where a person stands under a setup, when the script does not say. */
const home = (setup: Setup) => v(0, -setup.hipsBelow, -setup.distance);

/** Under another setup, a scripted place keeps its offset from where the script's own setup puts a person. */
const rootOf = (root: Vec3 | undefined, setups: { own: Setup; setup: Setup }): Vec3 => {
  if (!root) {
    return home(setups.setup);
  }
  return setups.setup === setups.own ? root : add(home(setups.setup), sub(root, home(setups.own)));
};

/** A seated script sits: thighs forward and shins down, unless it says otherwise. */
const SEAT: Partial<Record<BoneName, Vec3>> = {
  leftThigh: normalize(v(0, -0.15, 1)),
  rightThigh: normalize(v(0, -0.15, 1)),
  leftShin: v(0, -1, 0),
  rightShin: v(0, -1, 0),
};

/** The body at one moment of a script: its joints, hands and where it is. */
interface Posed {
  readonly joints: Joints;
  readonly hands: Hands;
  readonly root: Vec3;
}

const poseAt = (
  scriptPose: ScriptPose,
  proportions: Proportions,
  setups: { own: Setup; setup: Setup },
): Posed => {
  const seat = setups.own.stance === "seated" ? SEAT : {};
  const joints = posed(proportions, { ...seat, ...scriptPose.dirs }, scriptPose.turn ?? 0);
  const frames = boneFrames(joints);
  const hand = (side: "left" | "right") =>
    handPoints(
      side,
      { frame: frames[`${side}Hand`], wrist: joints[`${side}Wrist`], size: proportions.hand },
      { grip: scriptPose.grip?.[side] ?? 0, pinch: scriptPose.pinch?.[side] ?? 0 },
    );
  return {
    joints,
    hands: { left: hand("left"), right: hand("right") },
    root: rootOf(scriptPose.root, setups),
  };
};

/** The truth of a moment: the joints, the bones' frames with the head and palms turned as they really are, the hands. */
const truthOf = (pose: Posed): Synth["truth"][number] => {
  const { joints, hands } = pose;
  const across = (side: "left" | "right") =>
    normalize(sub(nth(hands[side], H.indexMcp), nth(hands[side], H.pinkyMcp)));
  const bones = boneFrames(joints, {
    headLeft: normalize(sub(joints.leftShoulder, joints.rightShoulder)),
    palmAcross: { left: across("left"), right: across("right") },
  });
  return { joints, bones, root: pose.root, hands };
};

/** What the trackers report of a body at one moment. */
const observe = (seeing: Seeing, pose: Posed, hidden: Set<number>): Omit<Frame, "t"> => {
  const points = poseLandmarks(pose.joints, pose.hands);
  const observed = observePose(seeing, { points, root: pose.root, hidden });
  return { pose: observed, hands: observeHands(seeing, pose, hidden) };
};

/** How a take is seen: its camera's size and field of view, the noise, and the seeded random source. */
const seeingOf = (options: SynthOptions, setup: Setup) => {
  const size = options.camera ?? { width: 640, height: 480 };
  const fov = size.fov ?? setup.fov;
  const seeing: Seeing = {
    camera: cameraOf(fov, size),
    rng: random(options.seed ?? 7),
    worldNoise: options.worldNoise ?? 0.008,
    imageNoise: options.imageNoise ?? 0.0015,
  };
  return { seeing, camera: { width: size.width, height: size.height, facing: setup.facing, fov } };
};

/** Plays a script into a take, seen from a camera at the origin looking down -z. */
export const synthesize = (script: Script, options: SynthOptions = {}): Synth => {
  const setupId = options.setup ?? script.setup;
  const setups = { own: SETUPS[script.setup], setup: SETUPS[setupId] };
  const fps = options.fps ?? 30;
  const { seeing, camera } = seeingOf(options, setups.setup);
  const proportions = proportionsFor(options.height ?? 1.72);
  const frames: Frame[] = [];
  const truth: Synth["truth"][number][] = [];
  for (let i = 0; i <= script.seconds * fps; i++) {
    const t = (i / fps) * 1000;
    const scriptPose = script.at(t / 1000);
    const pose = poseAt(scriptPose, proportions, setups);
    truth.push(truthOf(pose));
    frames.push({ t, ...observe(seeing, pose, new Set(scriptPose.hidden ?? [])) });
  }
  const take: Take = {
    version: 1,
    name: script.name,
    setup: setupId,
    camera,
    created: "2026-01-01T00:00:00.000Z",
    notes: script.notes,
    frames,
  };
  return { take, truth, proportions };
};
