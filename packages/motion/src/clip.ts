// A solved take as an animation clip, for export (bvh.ts, gltf.ts): a skeleton of one joint per bone and three per finger, its offsets
// from the person's rest pose, and frames at a steady rate, each with where the hips are and each joint's rotation
// relative to its parent. At rest every joint is unturned, so the offsets are the rest pose (standing, facing +z, arms
// out to the sides; see skeleton.ts), and a joint's rotation is its bone's turn from rest made local to its parent's.
import type { Body } from "./body";
import { faceWeights, headLocals, headOffsets } from "./clip-face";
import { fingerLocals, fingerOffsets } from "./clip-fingers";
import type { FingerJoint } from "./clip-fingers";
import { BONES, BONE_NAMES, BONE_PARENT, restPose } from "./skeleton";
import type { BoneName, JointName } from "./skeleton";
import { IDENTITY, add, conjugate, lerp, qmul, rotate, slerp, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

export interface ClipJoint {
  /** The bone it turns, as skeleton.ts names it, a finger joint (clip-fingers.ts), or the head (clip-face.ts). */
  readonly bone: BoneName | FingerJoint | "head";
  /** The index of its parent joint, or -1 for the hips. */
  readonly parent: number;
  /** Where it sits from its parent at rest, in meters. */
  readonly offset: Vec3;
  /** Where its bone ends, from it, when no joint starts there: the head, the hand tips, the toes. */
  readonly end?: Vec3;
}

export interface ClipFrame {
  /** Where the middle of the hips is, in meters: y its height over the floor, x and z from where the take began. */
  readonly root: Vec3;
  /** Each joint's rotation relative to its parent, in the joints' order. */
  readonly rotations: readonly Quat[];
  /** The face's expression weights, in FACE_SHAPES' order (face.ts), when the take had a face. */
  readonly face?: readonly number[];
}

export interface Clip {
  readonly fps: number;
  readonly joints: readonly ClipJoint[];
  readonly frames: readonly ClipFrame[];
}

const startOf = (bone: BoneName): JointName => BONES[bone][0];

/** The skeleton, parents first, for a person of these proportions. */
const jointsFor = (bodies: readonly Body[]): ClipJoint[] => {
  const rest = restPose(bodies[0]?.proportions);
  const starts = new Set(BONE_NAMES.map(startOf));
  const bones = BONE_NAMES.map((bone): ClipJoint => {
    const parent = BONE_PARENT[bone];
    const at = rest[startOf(bone)];
    const offset = parent ? sub(at, rest[startOf(parent)]) : v(0, 0, 0);
    const endJoint = BONES[bone][1];
    return {
      bone,
      parent: parent ? BONE_NAMES.indexOf(parent) : -1,
      offset,
      ...(starts.has(endJoint) ? {} : { end: sub(rest[endJoint], at) }),
    };
  });
  const fingers = fingerOffsets(bodies[0]?.proportions).map(({ segment, offset, end }, k) => ({
    bone: segment.name,
    parent:
      segment.segment === 1 ? BONE_NAMES.indexOf(`${segment.side}Hand`) : bones.length + k - 1,
    offset,
    ...(end ? { end } : {}),
  }));
  const neck = BONE_NAMES.indexOf("neck");
  const { offset: headAt, end: headEnd } = headOffsets(bodies[0]?.proportions);
  const head: ClipJoint = { bone: "head", parent: neck, offset: headAt, end: headEnd };
  // The head is a joint of its own, so the neck ends where it starts.
  const necked = bones.map((joint, k) =>
    k === neck ? { bone: joint.bone, parent: joint.parent, offset: joint.offset } : joint,
  );
  return [...necked, ...fingers, head];
};

/** Each bone's rotation relative to its parent's, from their turns from rest. */
const localRotations = (body: Body): Quat[] =>
  BONE_NAMES.map((bone) => {
    const parent = BONE_PARENT[bone];
    const own = body.rotations[bone];
    return parent ? qmul(conjugate(body.rotations[parent]), own) : own;
  });

/**
 * Where the hips are in each body: from `from` (the first seen root, by default), held over frames without one, at
 * standing height.
 */
const rootsOf = (bodies: readonly Body[], from?: Vec3): Vec3[] => {
  const first = from ?? bodies.find((body) => body.root)?.root ?? v(0, 0, 0);
  const rest = restPose(bodies[0]?.proportions);
  const standing = rest.hips.y - Math.min(rest.leftToe.y, rest.leftAnkle.y);
  let last = first;
  return bodies.map((body) => {
    last = body.root ?? last;
    return add(sub(last, first), v(0, standing, 0));
  });
};

/** The index of the last body at or before `t`, from `from` on. */
const indexAt = (bodies: readonly Body[], t: number, from: number): number => {
  let index = from;
  while (index + 1 < bodies.length && (bodies[index + 1]?.t ?? Infinity) <= t) {
    index += 1;
  }
  return index;
};

/**
 * The solved bodies as a clip at `fps`, each frame blended between the bodies either side of it; its hips from where
 * they first were, or from `from`, so several people's clips share one floor and one origin.
 */
export const clipOf = (bodies: readonly Body[], fps = 30, from?: Vec3): Clip => {
  const joints = jointsFor(bodies);
  const roots = rootsOf(bodies, from);
  const fingers = fingerLocals(bodies);
  const heads = headLocals(bodies);
  const locals = bodies.map((body, i) => [
    ...localRotations(body),
    ...(fingers[i] ?? []),
    heads[i] ?? IDENTITY,
  ]);
  const faces = faceWeights(bodies);
  const start = bodies[0]?.t ?? 0;
  const end = bodies.at(-1)?.t ?? start;
  const frames: ClipFrame[] = [];
  let index = 0;
  for (let k = 0; start + (k * 1000) / fps <= end || k === 0; k++) {
    const t = start + (k * 1000) / fps;
    index = indexAt(bodies, t, index);
    frames.push(blendAt({ bodies, roots, locals, faces }, index, t));
  }
  return { fps, joints, frames };
};

interface Solved {
  readonly bodies: readonly Body[];
  readonly roots: readonly Vec3[];
  readonly locals: readonly Quat[][];
  readonly faces: readonly (readonly number[])[] | null;
}

/** How far `t` is from body `index` toward the next one, 0 to 1. */
const shareAt = (bodies: readonly Body[], index: number, t: number): number => {
  const [here, next] = [bodies[index], bodies[index + 1]];
  if (!here || !next || next.t <= here.t) {
    return 0;
  }
  return Math.min(1, Math.max(0, (t - here.t) / (next.t - here.t)));
};

/** The face's weights blended from body `index` toward the next; undefined without a face. */
const faceAt = (faces: Solved["faces"], index: number, share: number): number[] | undefined => {
  const [here, next] = [faces?.[index], faces?.[index + 1]];
  return here?.map((weight, k) => weight + ((next?.[k] ?? weight) - weight) * share);
};

const blendAt = (solved: Solved, index: number, t: number): ClipFrame => {
  const share = shareAt(solved.bodies, index, t);
  const rootHere = solved.roots[index] ?? v(0, 0, 0);
  const rootNext = solved.roots[index + 1] ?? rootHere;
  const ownHere = solved.locals[index] ?? [];
  const ownNext = solved.locals[index + 1] ?? ownHere;
  const face = faceAt(solved.faces, index, share);
  return {
    root: lerp(rootHere, rootNext, share),
    rotations: ownHere.map((quat, k) => slerp(quat, ownNext[k] ?? quat, share)),
    ...(face ? { face } : {}),
  };
};

/** Where each joint is in a frame, by turning the offsets down the hierarchy: what a player of the clip shows. */
export const clipPose = (clip: Clip, frame: ClipFrame): Vec3[] => {
  const world: Quat[] = [];
  const at: Vec3[] = [];
  clip.joints.forEach((joint, k) => {
    const parentTurn = world[joint.parent] ?? IDENTITY;
    const own = frame.rotations[k] ?? IDENTITY;
    world[k] = joint.parent < 0 ? own : qmul(parentTurn, own);
    at[k] =
      joint.parent < 0
        ? frame.root
        : add(at[joint.parent] ?? frame.root, rotate(parentTurn, joint.offset));
  });
  return at;
};
