// A frame's body put together from its joints and its bones' directions: the bones' frames and rotations, and each
// joint's state.
import type { Body, JointState } from "./body";
import { REST_FRAMES, boneFrames } from "./bone-frames";
import { pair, pointAt, seenAll } from "./bone-directions";
import type { Across, Directions, Memory, Sight } from "./bone-directions";
import { BONES, BONE_NAMES, BONE_PARENT, JOINTS } from "./skeleton";
import type { BoneName, JointName, Joints } from "./skeleton";
import { conjugate, normalize, qmul, sub } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** Which limbs were seen above but not below, so their bend says nothing about their twist. */
const unbentOf = (dirs: Directions) => {
  const unbent = new Set<"leftArm" | "rightArm" | "leftLeg" | "rightLeg">();
  for (const side of ["left", "right"] as const) {
    if (dirs[`${side}UpperArm`].source === "seen" && dirs[`${side}Forearm`].source !== "seen") {
      unbent.add(`${side}Arm`);
    }
    if (dirs[`${side}Thigh`].source === "seen" && dirs[`${side}Shin`].source !== "seen") {
      unbent.add(`${side}Leg`);
    }
  }
  return unbent;
};

/** Each bone's rotation from its rest orientation, and its orientation relative to its parent. */
export const rotationsOf = (bones: Record<BoneName, Quat>) => {
  const rotations = {} as Record<BoneName, Quat>;
  const local = {} as Record<BoneName, Quat>;
  for (const bone of BONE_NAMES) {
    rotations[bone] = qmul(bones[bone], conjugate(REST_FRAMES[bone]));
    const parent = BONE_PARENT[bone];
    local[bone] = parent ? qmul(conjugate(bones[parent]), bones[bone]) : bones[bone];
  }
  return { rotations, local };
};

/** The bone whose far end each joint is; the shoulders and the hips' own joints go with the chest and the hips. */
const JOINT_BONE: Partial<Record<JointName, BoneName>> = Object.fromEntries(
  BONE_NAMES.map((bone) => [BONES[bone][1], bone]),
);

/** Each joint with its confidence: its bone's. */
const jointStates = (joints: Joints, dirs: Directions) => {
  const out = {} as Record<JointName, JointState>;
  for (const name of JOINTS) {
    const bone = JOINT_BONE[name] ?? (name.endsWith("Shoulder") ? "chest" : "hips");
    out[name] = { p: joints[name], confidence: dirs[bone].confidence, source: dirs[bone].source };
  }
  return out;
};

/** The line from the right ear to the left, when both were seen; else the shoulders'. */
export const headLeftOf = (sight: Sight, memory: Memory, across: Across): Vec3 => {
  const [left, right] = pair("Ear") as [number, number];
  if (sight.world && seenAll(sight, [left, right]) >= memory.visible) {
    return normalize(sub(pointAt(sight, left), pointAt(sight, right)), across.shouldersLeft);
  }
  return across.shouldersLeft;
};

/** A frame's body from its joints and bones' directions: the bones' frames and rotations, and each joint's state. */
export const bodyOf = (
  posed: {
    joints: Joints;
    dirs: Directions;
    headLeft: Vec3;
    palmAcross: { left?: Vec3; right?: Vec3 };
  },
  rest: Omit<Body, "joints" | "bones" | "rotations" | "local">,
): Body => {
  const { joints, dirs } = posed;
  const bones = boneFrames(joints, {
    headLeft: posed.headLeft,
    palmAcross: posed.palmAcross,
    unbent: unbentOf(dirs),
  });
  const { rotations, local } = rotationsOf(bones);
  const { t, root, hands, proportions, seen } = rest;
  return {
    t,
    joints: jointStates(joints, dirs),
    bones,
    rotations,
    local,
    root,
    hands,
    proportions,
    seen,
  };
};
