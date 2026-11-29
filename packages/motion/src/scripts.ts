// Scripted movements for made-up takes: a few written by hand, one per kind of thing worth testing, and random ones
// made from a seed, played by `synthesize`.
import { P } from "./landmarks";
import type { BoneName } from "./skeleton";
import { SETUPS } from "./setups";
import type { SetupId } from "./setups";
import { random } from "./seeded";
import type { Script } from "./synthetic";
import { add, axisAngle, cross, normalize, rotate, scale, v } from "./vec";
import type { Vec3 } from "./vec";
import { nth } from "./nth";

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
      // Up from one second to two, held, down from three to four.
      const k = Math.max(0, Math.min(1, t - 1, 4 - t));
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

/** A key pose of a random movement. */
interface KeyPose {
  readonly left: KeyArm;
  readonly right: KeyArm;
  readonly lean: number;
  readonly side: number;
  readonly turn: number;
  readonly squat: number;
  readonly legs: { readonly left: KeyLeg; readonly right: KeyLeg };
}

/** A direction for the upper arm, how far the elbow bends, and how the bend is turned about the upper arm. */
interface KeyArm {
  readonly upper: Vec3;
  readonly bend: number;
  readonly roll: number;
}

interface KeyLeg {
  readonly lift: number;
  readonly out: number;
  readonly soft: number;
}

/** A number from `low` to `high`. */
type Between = (low: number, high: number) => number;

/** A key pose made up at random: a squat two times in five, a lifted leg one in four, standing; otherwise soft knees. */
const keyPose = (rng: { next(): number }, between: Between, standing: boolean): KeyPose => {
  // Anywhere from hanging to overhead, across the chest to out to the side, forward or a little behind.
  const arm = (side: 1 | -1): KeyArm => {
    const upward = between(-1, 1);
    const out = side * between(-0.5, 1);
    const fwd = between(-0.4, 1);
    return {
      upper: dir(out, upward, fwd),
      bend: between(0, 145) * deg,
      roll: between(-70, 70) * deg,
    };
  };
  const squat = standing && rng.next() < 0.4 ? between(0.2, 1) : 0;
  const leg = (): KeyLeg => ({
    lift: standing && rng.next() < 0.25 ? between(10, 60) * deg : 0,
    out: between(-0.1, 0.25),
    soft: between(0, 15) * deg,
  });
  return {
    left: arm(1),
    right: arm(-1),
    lean: between(-15, 40) * deg,
    side: between(-12, 12) * deg,
    turn: between(-45, 45) * deg,
    squat,
    legs: { left: leg(), right: leg() },
  };
};

const ease = (x: number) => x * x * (3 - 2 * x);

const mix = (from: number, to: number, k: number) => from + (to - from) * k;

/** Two key poses and how far between them a moment is, eased. */
interface Between2 {
  readonly from: KeyPose;
  readonly to: KeyPose;
  readonly k: number;
}

type Dirs = Partial<Record<BoneName, Vec3>>;

/**
 * The arm eased between its key poses. The elbow bends about an axis square to the upper arm, turned about it by the
 * roll: forearm forward of it. The axis already points opposite ways for the two arms, as their upper arms do, so both
 * bend by the same sign.
 */
const armDirs = (dirs: Dirs, keys: Between2, side: "left" | "right") => {
  const [from, to] = [keys.from[side], keys.to[side]];
  const upper = normalize(add(scale(from.upper, 1 - keys.k), scale(to.upper, keys.k)), to.upper);
  const sideways = normalize(cross(upper, v(0, 0, 1)), v(1, 0, 0));
  const hingeAxis = rotate(axisAngle(upper, mix(from.roll, to.roll, keys.k)), sideways);
  const fore = rotate(axisAngle(hingeAxis, mix(from.bend, to.bend, keys.k)), upper);
  dirs[`${side}UpperArm`] = upper;
  dirs[`${side}Forearm`] = fore;
  dirs[`${side}Hand`] = fore;
};

/**
 * The leg eased between its key poses. The thigh swings forward by the squat and the lift; the knee bends back by the
 * squat, the lift and a little softness, so the shin never swings forward of the thigh.
 */
const legDirs = (dirs: Dirs, keys: Between2 & { squat: number }, side: "left" | "right") => {
  const [from, to] = [keys.from.legs[side], keys.to.legs[side]];
  const lift = mix(from.lift, to.lift, keys.k);
  const thighAngle = keys.squat * 70 * deg + lift;
  const knee = keys.squat * 100 * deg + lift * 1.2 + mix(from.soft, to.soft, keys.k);
  const out = (side === "left" ? 1 : -1) * mix(from.out, to.out, keys.k) * 0.3;
  dirs[`${side}Thigh`] = dir(out, -Math.cos(thighAngle), Math.sin(thighAngle));
  dirs[`${side}Shin`] = dir(out * 0.5, -Math.cos(thighAngle - knee), Math.sin(thighAngle - knee));
};

/**
 * A movement made up at random, the same for the same seed: the torso leaning, bending and turning, each arm reaching
 * somewhere new every second or so (the elbow bending only as elbows do), and, standing, the knees bending into a
 * squat or one leg lifting as in a step, eased from pose to pose. Seated, the legs stay seated. Thousands of them,
 * rendered and tracked on the bench, are labelled examples of how the tracker errs.
 */
export const randomScript = (seed: number, setup: SetupId = "phone-stand", seconds = 6): Script => {
  const rng = random(seed * 7919 + 13);
  const between: Between = (low, high) => low + (high - low) * rng.next();
  const keys = Math.ceil(seconds) + 1;
  const standing = SETUPS[setup].stance === "standing";
  // One key pose a second.
  const poses = Array.from({ length: keys }, () => keyPose(rng, between, standing));
  const home = SETUPS[setup];
  return {
    name: `Random ${String(seed)}`,
    setup,
    seconds,
    notes: `A made-up movement, seed ${String(seed)}.`,
    at: (t) => {
      const i = Math.min(keys - 2, Math.floor(t));
      const at = { from: nth(poses, i), to: nth(poses, i + 1), k: ease(Math.min(1, t - i)) };
      const { from, to, k } = at;
      const torso = dir(
        Math.sin(mix(from.side, to.side, k)),
        1,
        Math.sin(mix(from.lean, to.lean, k)),
      );
      const dirs: Dirs = { hips: torso, spine: torso, chest: torso, neck: torso };
      armDirs(dirs, at, "left");
      armDirs(dirs, at, "right");
      const squat = mix(from.squat, to.squat, k);
      if (standing) {
        legDirs(dirs, { ...at, squat }, "left");
        legDirs(dirs, { ...at, squat }, "right");
      }
      return {
        dirs,
        turn: mix(from.turn, to.turn, k),
        root: v(0, -home.hipsBelow - 0.45 * squat, -home.distance),
      };
    },
  };
};
