// Takes made up from scripted movements: a known body moved by a script, seen through a pinhole camera, with the
// tracker's noise, its misses and parts leaving the frame. They are what the solver is tested against, since for them
// the truth is known, and they let the playground show something before a camera is on.
import { H, P } from "./landmarks";
import type { Landmark } from "./landmarks";
import { boneLength, proportionsFor, restPose } from "./skeleton";
import type { BoneName, JointName, Joints, Proportions } from "./skeleton";
import { SETUPS } from "./setups";
import type { SetupId } from "./setups";
import { boneFrames } from "./solve";
import type { Frame, HandObservation, Take } from "./take";
import { add, axisAngle, cross, normalize, rotate, scale, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";
import { nth } from "./nth";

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

/** A seeded random source, so a synthetic take is the same each time it's made. */
const random = (seed: number) => {
  let value = seed >>> 0 || 1;
  const next = (): number => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 4294967296;
  };
  return {
    next,
    gauss: (): number => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next()),
  };
};

/** Joints from bone directions at given proportions, the same forward kinematics the solver uses. */
export const posed = (
  proportions: Proportions,
  dirs: Partial<Record<BoneName, Vec3>>,
  turn = 0,
): Joints => {
  const rest = restPose(proportions);
  const turnQ = axisAngle(v(0, 1, 0), turn);
  const restDir = (bone: BoneName, from: JointName, to: JointName): Vec3 =>
    rotate(turnQ, normalize(dirs[bone] ?? sub(rest[to], rest[from])));
  const j = {} as Record<JointName, Vec3>;
  const vec = (from: Vec3, bone: BoneName, jointA: JointName, jointC: JointName) =>
    add(from, scale(restDir(bone, jointA, jointC), boneLength(proportions, bone)));
  j.hips = v(0, 0, 0);
  j.spine = vec(j.hips, "hips", "hips", "spine");
  j.chest = vec(j.spine, "spine", "spine", "chest");
  j.neck = vec(j.chest, "chest", "chest", "neck");
  j.head = vec(j.neck, "neck", "neck", "head");
  const left = rotate(turnQ, v(1, 0, 0));
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    j[`${side}Shoulder`] = add(j.neck, scale(left, (sign * proportions.shoulderWidth) / 2));
    j[`${side}Elbow`] = vec(
      j[`${side}Shoulder`],
      `${side}UpperArm`,
      `${side}Shoulder`,
      `${side}Elbow`,
    );
    j[`${side}Wrist`] = vec(j[`${side}Elbow`], `${side}Forearm`, `${side}Elbow`, `${side}Wrist`);
    j[`${side}HandTip`] = vec(j[`${side}Wrist`], `${side}Hand`, `${side}Wrist`, `${side}HandTip`);
    j[`${side}Hip`] = add(j.hips, scale(left, (sign * proportions.hipWidth) / 2));
    j[`${side}Knee`] = vec(j[`${side}Hip`], `${side}Thigh`, `${side}Hip`, `${side}Knee`);
    j[`${side}Ankle`] = vec(j[`${side}Knee`], `${side}Shin`, `${side}Knee`, `${side}Ankle`);
    j[`${side}Toe`] = vec(j[`${side}Ankle`], `${side}Foot`, `${side}Ankle`, `${side}Toe`);
  }
  return j;
};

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

/**
 * A hand's points in body space: the open hand scaled to `size`, its fingers curled toward the palm by `grip`, its
 * thumb and index tips brought together by `pinch`, set on the wrist along the hand bone's frame.
 */
export const handPoints = (
  side: "left" | "right",
  frameQ: Quat,
  wrist: Vec3,
  size: number,
  grip = 0,
  pinch = 0,
): Vec3[] => {
  const k = size / 0.095;
  // The palm faces the frame's -z for a left hand and +z for a right one (their frames mirror each other).
  const palm = side === "left" ? -1 : 1;
  const local = OPEN_HAND.map(([x, y, z]) => v(x * k, y * k, z * k * palm));
  for (const [value, chain] of CHAINS.entries()) {
    const amount = value === 0 ? grip * 0.5 : grip;
    // Each joint of the finger bends by a share of the curl, toward the palm, about the axis across the hand.
    for (let i = 0; i < chain.length - 1; i++) {
      const pivot = nth(local, chain[i]!);
      const quat = axisAngle(v(1, 0, 0), -palm * amount * (Math.PI / 2.4));
      for (let n = i + 1; n < chain.length; n++) {
        local[nth(chain, n)] = add(pivot, rotate(quat, sub(nth(local, chain[n]!), pivot)));
      }
    }
  }
  if (pinch > 0) {
    // The thumb and index tips meet halfway, the joints before them following part of the way.
    const meet = scale(add(nth(local, H.thumbTip), nth(local, H.indexTip)), 0.5);
    for (const [tip, chain] of [
      [H.thumbTip, CHAINS[0]],
      [H.indexTip, CHAINS[1]],
    ] as const) {
      const shift = scale(sub(meet, nth(local, tip)), pinch);
      chain.forEach(
        (idx, i) => (local[idx] = add(nth(local, idx), scale(shift, i / (chain.length - 1)))),
      );
    }
  }
  return local.map((vec) => add(wrist, rotate(frameQ, vec)));
};

/** The body's 33 landmarks from its joints and hands, as a tracker would place them. */
const poseLandmarks = (j: Joints, hands: { left: Vec3[]; right: Vec3[] }, turn: number): Vec3[] => {
  const turnQ = axisAngle(v(0, 1, 0), turn);
  const upward = normalize(sub(j.head, j.neck));
  const left = normalize(sub(j.leftShoulder, j.rightShoulder));
  const fwd = normalize(cross(left, upward));
  void turnQ;
  const at = (base: Vec3, valueF: number, valueU: number, magnitude: number) =>
    add(base, add(scale(fwd, valueF), add(scale(upward, valueU), scale(left, magnitude))));
  const out: Vec3[] = new Array(33);
  out[P.nose] = at(j.head, 0.1, -0.01, 0);
  out[P.leftEyeInner] = at(j.head, 0.085, 0.03, 0.015);
  out[P.leftEye] = at(j.head, 0.08, 0.03, 0.032);
  out[P.leftEyeOuter] = at(j.head, 0.075, 0.03, 0.048);
  out[P.rightEyeInner] = at(j.head, 0.085, 0.03, -0.015);
  out[P.rightEye] = at(j.head, 0.08, 0.03, -0.032);
  out[P.rightEyeOuter] = at(j.head, 0.075, 0.03, -0.048);
  out[P.leftEar] = at(j.head, 0, 0, 0.075);
  out[P.rightEar] = at(j.head, 0, 0, -0.075);
  out[P.mouthLeft] = at(j.head, 0.085, -0.05, 0.025);
  out[P.mouthRight] = at(j.head, 0.085, -0.05, -0.025);
  for (const side of ["left", "right"] as const) {
    const LENGTH = (n: string) => P[`${side}${n}` as keyof typeof P];
    out[LENGTH("Shoulder")] = j[`${side}Shoulder`];
    out[LENGTH("Elbow")] = j[`${side}Elbow`];
    out[LENGTH("Wrist")] = j[`${side}Wrist`];
    out[LENGTH("Pinky")] = nth(hands[side], H.pinkyMcp);
    out[LENGTH("Index")] = nth(hands[side], H.indexMcp);
    out[LENGTH("Thumb")] = nth(hands[side], H.thumbIp);
    out[LENGTH("Hip")] = j[`${side}Hip`];
    out[LENGTH("Knee")] = j[`${side}Knee`];
    out[LENGTH("Ankle")] = j[`${side}Ankle`];
    const foot = normalize(sub(j[`${side}Toe`], j[`${side}Ankle`]));
    out[LENGTH("Heel")] = add(j[`${side}Ankle`], add(scale(foot, -0.05), v(0, -0.04, 0)));
    out[LENGTH("FootIndex")] = j[`${side}Toe`];
  }
  return out;
};

/** Plays a script into a take, seen from a camera at the origin looking down -z. */
export const synthesize = (script: Script, options: SynthOptions = {}): Synth => {
  const setupId = options.setup ?? script.setup;
  const own = SETUPS[script.setup];
  const setup = SETUPS[setupId];
  const fps = options.fps ?? 30;
  const rng = random(options.seed ?? 7);
  const amount = options.worldNoise ?? 0.008;
  const imn = options.imageNoise ?? 0.0015;
  const cam = options.camera ?? { width: 640, height: 480 };
  const fov = cam.fov ?? setup.fov;
  const focalX = 0.5 / Math.tan((fov * Math.PI) / 360);
  const aspect = cam.height / cam.width;
  const proportions = proportionsFor(options.height ?? 1.72);
  const frames: Frame[] = [];
  const truth: Synth["truth"][number][] = [];
  const project = (vec: Vec3): { x: number; y: number; inside: boolean } => {
    const value = -vec.z;
    const x = 0.5 + (focalX * vec.x) / value;
    const y = 0.5 + (focalX * -vec.y) / value / aspect;
    return { x, y, inside: value > 0.05 && x >= 0 && x <= 1 && y >= 0 && y <= 1 };
  };
  const noisy = (valueA: number, valueS: number) => valueA + rng.gauss() * valueS;
  for (let i = 0; i <= script.seconds * fps; i++) {
    const t = (i / fps) * 1000;
    const scriptPose = script.at(t / 1000);
    const turn = scriptPose.turn ?? 0;
    // A seated script sits: thighs forward and shins down, unless it says otherwise.
    const seat =
      own.stance === "seated"
        ? {
            leftThigh: dir(0, -0.15, 1),
            rightThigh: dir(0, -0.15, 1),
            leftShin: v(0, -1, 0),
            rightShin: v(0, -1, 0),
          }
        : {};
    const j = posed(proportions, { ...seat, ...scriptPose.dirs }, turn);
    // Under another setup, a scripted place is kept but moved out to that setup's distance.
    const home = (setupU: typeof setup) => v(0, -setupU.hipsBelow, -setupU.distance);
    // Under another setup, a scripted place keeps its offset from where the script's own setup puts a person.
    const root = scriptPose.root
      ? setup === own
        ? scriptPose.root
        : add(home(setup), sub(scriptPose.root, home(own)))
      : home(setup);
    const handFrames = boneFrames(j);
    const hands = {
      left: handPoints(
        "left",
        handFrames.leftHand,
        j.leftWrist,
        proportions.hand,
        scriptPose.grip?.left ?? 0,
        scriptPose.pinch?.left ?? 0,
      ),
      right: handPoints(
        "right",
        handFrames.rightHand,
        j.rightWrist,
        proportions.hand,
        scriptPose.grip?.right ?? 0,
        scriptPose.pinch?.right ?? 0,
      ),
    };
    const across = (side: "left" | "right") =>
      normalize(sub(nth(hands[side], H.indexMcp), nth(hands[side], H.pinkyMcp)));
    const ear = normalize(sub(j.leftShoulder, j.rightShoulder));
    truth.push({
      joints: j,
      bones: boneFrames(j, {
        headLeft: ear,
        palmAcross: { left: across("left"), right: across("right") },
      }),
      root,
      hands,
    });
    const body = poseLandmarks(j, hands, turn);
    const hidden = new Set(scriptPose.hidden ?? []);
    const image: Landmark[] = [];
    const world: Landmark[] = [];
    body.forEach((vec, k) => {
      const at = project(add(vec, root));
      const seen = at.inside && !hidden.has(k);
      // A missed point is still reported, as trackers do, but far off and marked unlikely.
      const off = seen ? 1 : 12;
      image.push({
        x: noisy(at.x, imn * off),
        y: noisy(at.y, imn * off),
        z: -vec.z * focalX * 0.5,
        visibility: seen ? 0.95 + rng.next() * 0.04 : 0.05 + rng.next() * 0.2,
      });
      world.push({
        x: noisy(vec.x, amount * off),
        y: noisy(-vec.y, amount * off),
        z: noisy(-vec.z, amount * off),
        visibility: nth(image, k).visibility!,
      });
    });
    const handObs: HandObservation[] = [];
    for (const side of ["left", "right"] as const) {
      const wristIdx = side === "left" ? P.leftWrist : P.rightWrist;
      const at = project(add(j[`${side}Wrist`], root));
      if (!at.inside || hidden.has(wristIdx)) {
        continue;
      }
      const pts = hands[side];
      const center = scale(
        pts.reduce((vecA, vecB) => add(vecA, vecB), v(0, 0, 0)),
        1 / pts.length,
      );
      handObs.push({
        side,
        score: 0.95,
        image: pts.map((vec) => {
          const projected = project(add(vec, root));
          return { x: noisy(projected.x, imn * 0.5), y: noisy(projected.y, imn * 0.5), z: 0 };
        }),
        world: pts.map((vecQ) => {
          const vecR = sub(vecQ, center);
          return {
            x: noisy(vecR.x, amount * 0.3),
            y: noisy(-vecR.y, amount * 0.3),
            z: noisy(-vecR.z, amount * 0.3),
          };
        }),
      });
    }
    frames.push({ t, pose: { image, world }, hands: handObs });
  }
  const take: Take = {
    version: 1,
    name: script.name,
    setup: setupId,
    camera: { width: cam.width, height: cam.height, facing: setup.facing, fov },
    created: "2026-01-01T00:00:00.000Z",
    notes: script.notes,
    frames,
  };
  return { take, truth, proportions: proportions };
};

const deg = Math.PI / 180;

const dir = (x: number, y: number, z: number): Vec3 => normalize(v(x, y, z));

const wave = (t: number, value: number) => Math.sin(2 * Math.PI * value * t);

/** A few scripted movements, one per kind of thing worth testing. */
export const SCRIPTS: readonly Script[] = [
  {
    name: "Wave",
    setup: "phone-stand",
    seconds: 4,
    notes: "Standing, the right hand raised and waving, the left arm hanging.",
    at: (t) => {
      const value = wave(t, 1.5) * 35 * deg;
      return {
        dirs: {
          rightUpperArm: dir(-1, 0.6, 0.1),
          rightForearm: dir(-Math.sin(value), Math.cos(value), 0.05),
          rightHand: dir(-Math.sin(value) * 1.2, Math.cos(value), 0.05),
          leftUpperArm: dir(0.15, -1, 0.05),
          leftForearm: dir(0.05, -1, 0.3),
          leftHand: dir(0, -1, 0.2),
        },
        grip: { left: 0.4 },
      };
    },
  },
  {
    name: "Reach and pinch",
    setup: "desk",
    seconds: 4,
    notes: "Seated at a webcam, reaching toward the screen and pinching, then back.",
    at: (t) => {
      const k = (1 - Math.cos(2 * Math.PI * 0.5 * t)) / 2;
      return {
        dirs: {
          rightUpperArm: dir(-0.1, -1 + 0.5 * k, 0.2 + 0.6 * k),
          rightForearm: dir(0.5 - 0.2 * k, 0.6 - 0.2 * k, 0.4 + 0.6 * k),
          rightHand: dir(0.3, 0.6, 0.6),
          leftUpperArm: dir(0.15, -1, 0.35),
          leftForearm: dir(-0.3, 0.5, 1),
          leftHand: dir(-0.2, 0.4, 1),
        },
        pinch: { right: k > 0.8 ? 1 : 0 },
      };
    },
  },
  {
    name: "Joust",
    setup: "desk",
    seconds: 5,
    notes:
      "Seated: the right arm couches a lance, the left holds the reins, leaning in and bracing, the torso turning.",
    at: (t) => {
      const lean = (1 - Math.cos(2 * Math.PI * 0.4 * t)) / 2;
      const swing = wave(t, 0.3) * 0.15;
      return {
        dirs: {
          hips: dir(swing * 0.3, 1, 0.1 + 0.35 * lean),
          spine: dir(swing * 0.3, 1, 0.1 + 0.35 * lean),
          chest: dir(swing * 0.3, 1, 0.1 + 0.35 * lean),
          neck: dir(0, 1, 0.1),
          rightUpperArm: dir(-0.25, -1, -0.35),
          rightForearm: dir(swing, 0.1, 1),
          rightHand: dir(swing, 0.1, 1),
          leftUpperArm: dir(0.1, -0.7, 0.6),
          leftForearm: dir(-0.4, 0.2, 1),
          leftHand: dir(-0.3, 0, 1),
        },
        grip: { right: 0.9, left: 0.8 },
        turn: wave(t, 0.4) * 12 * deg,
        // Back a little from the webcam, so the hips are just in view, as when playing.
        root: v(0, -0.35, -1.1),
      };
    },
  },
  {
    name: "Squat",
    setup: "phone-stand",
    seconds: 4,
    notes: "Standing, squatting down and up with the arms out in front.",
    at: (t) => {
      const k = (1 - Math.cos(2 * Math.PI * 0.5 * t)) / 2;
      const knee = 100 * k * deg;
      const thigh = dir(0, -Math.cos(knee * 0.7), Math.sin(knee * 0.7));
      const shin = dir(0, -Math.cos(knee * 0.3), -Math.sin(knee * 0.3));
      const torso = dir(0, 1, 0.5 * k);
      return {
        dirs: {
          hips: torso,
          spine: torso,
          chest: torso,
          leftThigh: thigh,
          rightThigh: thigh,
          leftShin: shin,
          rightShin: shin,
          leftUpperArm: dir(0.1, -0.3 + 0.3 * k, 1),
          rightUpperArm: dir(-0.1, -0.3 + 0.3 * k, 1),
          leftForearm: dir(0, 0, 1),
          rightForearm: dir(0, 0, 1),
          leftHand: dir(0, 0, 1),
          rightHand: dir(0, 0, 1),
        },
        root: v(0, -0.1 - 0.45 * k, -2.5),
      };
    },
  },
  {
    name: "Out of frame",
    setup: "desk",
    seconds: 5,
    notes:
      "Seated at a webcam: the right hand rises out of the top of the image, stays out a second, comes back; the left elbow is hidden behind the desk for a moment.",
    at: (t) => {
      const k = t < 1 ? 0 : t < 2 ? t - 1 : t < 3 ? 1 : t < 4 ? 4 - t : 0;
      return {
        dirs: {
          rightUpperArm: dir(-0.3, -1 + 2.2 * k, 0.4 - 0.2 * k),
          rightForearm: dir(0.3, 0.5 + 1.2 * k, 1 - 0.8 * k),
          rightHand: dir(0.2, 0.4 + k, 1 - 0.5 * k),
          leftUpperArm: dir(0.15, -1, 0.35),
          leftForearm: dir(-0.3, 0.5, 1),
        },
        hidden: t > 2.2 && t < 3.2 ? [P.leftElbow] : [],
      };
    },
  },
];

/**
 * A movement made up at random, the same for the same seed: the torso leaning, bending and turning, each arm reaching
 * somewhere new every second or so (the elbow bending only as elbows do), and, standing, the knees bending into a
 * squat or one leg lifting as in a step, eased from pose to pose. Seated, the legs stay seated. Thousands of them,
 * rendered and tracked on the bench, are labelled examples of how the tracker errs.
 */
export const randomScript = (seed: number, setup: SetupId = "phone-stand", seconds = 6): Script => {
  const rng = random(seed * 7919 + 13);
  const r = (valueA: number, valueB: number) => valueA + (valueB - valueA) * rng.next();
  const keys = Math.ceil(seconds) + 1;
  const standing = SETUPS[setup].stance === "standing";
  // One key pose a second: a direction for each upper arm, how far each elbow bends, the torso's lean and turn, and
  // standing, how deep a squat and how far each thigh lifts.
  const poses = Array.from({ length: keys }, () => {
    const arm = (side: 1 | -1) => {
      // Anywhere from hanging to overhead, across the chest to out to the side, forward or a little behind.
      const upward = r(-1, 1);
      const out = side * r(-0.5, 1);
      const fwd = r(-0.4, 1);
      return { upper: dir(out, upward, fwd), bend: r(0, 145) * deg, roll: r(-70, 70) * deg };
    };
    // A squat two times in five, a lifted leg one in four; otherwise standing with the knees a little soft.
    const squat = standing && rng.next() < 0.4 ? r(0.2, 1) : 0;
    const leg = () => ({
      lift: standing && rng.next() < 0.25 ? r(10, 60) * deg : 0,
      out: r(-0.1, 0.25),
      soft: r(0, 15) * deg,
    });
    return {
      left: arm(1),
      right: arm(-1),
      lean: r(-15, 40) * deg,
      side: r(-12, 12) * deg,
      turn: r(-45, 45) * deg,
      squat,
      legs: { left: leg(), right: leg() },
    };
  });
  const ease = (x: number) => x * x * (3 - 2 * x);
  const lerpV = (vecA: Vec3, vecB: Vec3, k: number) =>
    normalize(add(scale(vecA, 1 - k), scale(vecB, k)), vecB);
  const mix = (valueA: number, valueB: number, k: number) => valueA + (valueB - valueA) * k;
  const home = SETUPS[setup];
  return {
    name: `Random ${String(seed)}`,
    setup,
    seconds,
    notes: `A made-up movement, seed ${String(seed)}.`,
    at: (t) => {
      const i = Math.min(keys - 2, Math.floor(t));
      const k = ease(Math.min(1, t - i));
      const vecA = nth(poses, i);
      const vecB = nth(poses, i + 1);
      const torso = dir(
        Math.sin(mix(vecA.side, vecB.side, k)),
        1,
        Math.sin(mix(vecA.lean, vecB.lean, k)),
      );
      const dirs: Partial<Record<BoneName, Vec3>> = {
        hips: torso,
        spine: torso,
        chest: torso,
        neck: torso,
      };
      for (const side2 of ["left", "right"] as const) {
        const upper = lerpV(vecA[side2].upper, vecB[side2].upper, k);
        const bend = mix(vecA[side2].bend, vecB[side2].bend, k);
        const roll = mix(vecA[side2].roll, vecB[side2].roll, k);
        // The elbow bends about an axis square to the upper arm, turned about it by the roll: forearm forward of it. The
        // axis already points opposite ways for the two arms, as their upper arms do, so both bend by the same sign.
        const sideways = normalize(cross(upper, v(0, 0, 1)), v(1, 0, 0));
        const hingeAxis = rotate(axisAngle(upper, roll), sideways);
        const fore = rotate(axisAngle(hingeAxis, bend), upper);
        dirs[`${side2}UpperArm`] = upper;
        dirs[`${side2}Forearm`] = fore;
        dirs[`${side2}Hand`] = fore;
      }
      const squat = mix(vecA.squat, vecB.squat, k);
      if (standing) {
        for (const sideS of ["left", "right"] as const) {
          const side = sideS === "left" ? 1 : -1;
          // The thigh swings forward by the squat and the lift; the knee bends back by the squat, the lift and a little
          // softness, so the shin never swings forward of the thigh.
          const lift = mix(vecA.legs[sideS].lift, vecB.legs[sideS].lift, k);
          const thighAngle = squat * 70 * deg + lift;
          const knee =
            squat * 100 * deg + lift * 1.2 + mix(vecA.legs[sideS].soft, vecB.legs[sideS].soft, k);
          const out = side * mix(vecA.legs[sideS].out, vecB.legs[sideS].out, k) * 0.3;
          dirs[`${sideS}Thigh`] = dir(out, -Math.cos(thighAngle), Math.sin(thighAngle));
          dirs[`${sideS}Shin`] = dir(
            out * 0.5,
            -Math.cos(thighAngle - knee),
            Math.sin(thighAngle - knee),
          );
        }
      }
      return {
        dirs,
        turn: mix(vecA.turn, vecB.turn, k),
        root: v(0, -home.hipsBelow - 0.45 * squat, -home.distance),
      };
    },
  };
};
