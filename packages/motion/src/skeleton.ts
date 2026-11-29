// The body every tracker's points are fitted to and every character is driven from: a small skeleton of named joints
// in a fixed hierarchy, its rest pose, and how long its bones are for a given person.
//
// Body space: meters, the middle of the hips at the origin, y up, z toward the camera, x to the camera's right, which
// is the person's left while they face it. Its axes are the camera's, turned upright; a body that turns toward or away
// from the camera turns in it.
import { add, frame, normalize, scale, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

export const JOINTS = [
  "hips",
  "spine",
  "chest",
  "neck",
  "head",
  "leftShoulder",
  "leftElbow",
  "leftWrist",
  "leftHandTip",
  "rightShoulder",
  "rightElbow",
  "rightWrist",
  "rightHandTip",
  "leftHip",
  "leftKnee",
  "leftAnkle",
  "leftToe",
  "rightHip",
  "rightKnee",
  "rightAnkle",
  "rightToe",
] as const;

export type JointName = (typeof JOINTS)[number];

/** Each joint's parent; the hips have none. */
export const PARENT: Record<JointName, JointName | null> = {
  hips: null,
  spine: "hips",
  chest: "spine",
  neck: "chest",
  head: "neck",
  leftShoulder: "chest",
  leftElbow: "leftShoulder",
  leftWrist: "leftElbow",
  leftHandTip: "leftWrist",
  rightShoulder: "chest",
  rightElbow: "rightShoulder",
  rightWrist: "rightElbow",
  rightHandTip: "rightWrist",
  leftHip: "hips",
  leftKnee: "leftHip",
  leftAnkle: "leftKnee",
  leftToe: "leftAnkle",
  rightHip: "hips",
  rightKnee: "rightHip",
  rightAnkle: "rightKnee",
  rightToe: "rightAnkle",
};

/**
 * The bones a character is driven by, each from one joint toward another: its rotation turns its rest direction to
 * where it points now, its twist fixed by a side hint (see `boneFrames` in solve.ts).
 */
export const BONES = {
  hips: ["hips", "spine"],
  spine: ["spine", "chest"],
  chest: ["chest", "neck"],
  neck: ["neck", "head"],
  leftUpperArm: ["leftShoulder", "leftElbow"],
  leftForearm: ["leftElbow", "leftWrist"],
  leftHand: ["leftWrist", "leftHandTip"],
  rightUpperArm: ["rightShoulder", "rightElbow"],
  rightForearm: ["rightElbow", "rightWrist"],
  rightHand: ["rightWrist", "rightHandTip"],
  leftThigh: ["leftHip", "leftKnee"],
  leftShin: ["leftKnee", "leftAnkle"],
  leftFoot: ["leftAnkle", "leftToe"],
  rightThigh: ["rightHip", "rightKnee"],
  rightShin: ["rightKnee", "rightAnkle"],
  rightFoot: ["rightAnkle", "rightToe"],
} as const satisfies Record<string, readonly [JointName, JointName]>;

export type BoneName = keyof typeof BONES;

export const BONE_NAMES = Object.keys(BONES) as BoneName[];

/** Each bone's parent bone, for local rotations; the hips bone has none. */
export const BONE_PARENT: Record<BoneName, BoneName | null> = {
  hips: null,
  spine: "hips",
  chest: "spine",
  neck: "chest",
  leftUpperArm: "chest",
  leftForearm: "leftUpperArm",
  leftHand: "leftForearm",
  rightUpperArm: "chest",
  rightForearm: "rightUpperArm",
  rightHand: "rightForearm",
  leftThigh: "hips",
  leftShin: "leftThigh",
  leftFoot: "leftShin",
  rightThigh: "hips",
  rightShin: "rightThigh",
  rightFoot: "rightShin",
};

/** How long a person's bones are, in meters, and how wide their shoulders and hips. */
export interface Proportions {
  /** From the middle of the hips to the middle of the shoulders. */
  readonly torso: number;
  /** From the middle of the shoulders to the middle of the ears. */
  readonly neck: number;
  readonly shoulderWidth: number;
  readonly hipWidth: number;
  readonly upperArm: number;
  readonly forearm: number;
  /** From the wrist to the knuckle of the middle finger. */
  readonly hand: number;
  readonly thigh: number;
  readonly shin: number;
  /** From the ankle to the tip of the foot. */
  readonly foot: number;
}

/** Average proportions for a person of the given height, in meters. */
export const proportionsFor = (height = 1.72): Proportions => {
  const k = height / 1.72;
  return {
    torso: 0.5 * k,
    neck: 0.2 * k,
    shoulderWidth: 0.36 * k,
    hipWidth: 0.2 * k,
    upperArm: 0.29 * k,
    forearm: 0.25 * k,
    hand: 0.095 * k,
    thigh: 0.43 * k,
    shin: 0.41 * k,
    foot: 0.16 * k,
  };
};

/** Where the spine and the chest sit along the torso, from the hips (0) to the shoulders (1). */
export const SPINE_AT = 0.35;

export const CHEST_AT = 0.7;

/** Each bone's length for given proportions, the torso split at the spine and the chest. */
export const boneLength = (proportions: Proportions, bone: BoneName): number =>
  BONE_LENGTH[bone](proportions);

const BONE_LENGTH: Record<BoneName, (proportions: Proportions) => number> = {
  hips: (proportions) => proportions.torso * SPINE_AT,
  spine: (proportions) => proportions.torso * (CHEST_AT - SPINE_AT),
  chest: (proportions) => proportions.torso * (1 - CHEST_AT),
  neck: (proportions) => proportions.neck,
  leftUpperArm: (proportions) => proportions.upperArm,
  rightUpperArm: (proportions) => proportions.upperArm,
  leftForearm: (proportions) => proportions.forearm,
  rightForearm: (proportions) => proportions.forearm,
  leftHand: (proportions) => proportions.hand,
  rightHand: (proportions) => proportions.hand,
  leftThigh: (proportions) => proportions.thigh,
  rightThigh: (proportions) => proportions.thigh,
  leftShin: (proportions) => proportions.shin,
  rightShin: (proportions) => proportions.shin,
  leftFoot: (proportions) => proportions.foot,
  rightFoot: (proportions) => proportions.foot,
};

export type Joints = Record<JointName, Vec3>;

/**
 * The rest pose: standing, facing the camera (+z), arms out to the sides with the palms down and the elbows a little
 * bent forward, knees a little bent forward, so each hinge has a direction to be measured from.
 */
export const restPose = (proportions: Proportions = proportionsFor()): Joints => {
  const left = restArm(proportions, 1);
  const right = restArm(proportions, -1);
  const leftLeg = restLeg(proportions, 1);
  const rightLeg = restLeg(proportions, -1);
  return {
    hips: v(0, 0, 0),
    spine: v(0, proportions.torso * SPINE_AT, 0),
    chest: v(0, proportions.torso * CHEST_AT, 0),
    neck: v(0, proportions.torso, 0),
    head: v(0, proportions.torso + proportions.neck, 0),
    leftShoulder: left.shoulder,
    leftElbow: left.elbow,
    leftWrist: left.wrist,
    leftHandTip: left.tip,
    rightShoulder: right.shoulder,
    rightElbow: right.elbow,
    rightWrist: right.wrist,
    rightHandTip: right.tip,
    leftHip: leftLeg.hip,
    leftKnee: leftLeg.knee,
    leftAnkle: leftLeg.ankle,
    leftToe: leftLeg.toe,
    rightHip: rightLeg.hip,
    rightKnee: rightLeg.knee,
    rightAnkle: rightLeg.ankle,
    rightToe: rightLeg.toe,
  };
};

/** An arm at rest, out to the side (+1 left, -1 right), palm down, the elbow a little bent forward. */
const restArm = (proportions: Proportions, side: 1 | -1) => {
  const shoulder = v((side * proportions.shoulderWidth) / 2, proportions.torso, 0);
  const elbow = add(shoulder, scale(normalize(v(side, 0, 0.08)), proportions.upperArm));
  const wrist = add(elbow, scale(normalize(v(side, 0, 0.12)), proportions.forearm));
  const tip = add(wrist, scale(v(side, 0, 0), proportions.hand));
  return { shoulder, elbow, wrist, tip };
};

/** A leg at rest, the knee a little bent forward. */
const restLeg = (proportions: Proportions, side: 1 | -1) => {
  const hip = v((side * proportions.hipWidth) / 2, 0, 0);
  const knee = add(hip, scale(normalize(v(0, -1, 0.04)), proportions.thigh));
  const ankle = add(knee, scale(normalize(v(0, -1, -0.04)), proportions.shin));
  const toe = add(ankle, scale(normalize(v(0, -0.25, 1)), proportions.foot));
  return { hip, knee, ankle, toe };
};

/** A frame for a bone pointing along `along`, twisted by `side`: re-exported so callers needn't reach into vec.ts. */
export const boneFrame = (along: Vec3, side: Vec3): Quat => frame(along, side);
