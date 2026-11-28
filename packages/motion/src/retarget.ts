// Driving a rigged character from a solved body. A character's skeleton has its own bone names, proportions and rest
// pose (a T, an A, arms anywhere); what carries over is how each bone has turned from its rest. For each mapped bone,
// the character's rest frame is measured the same way the solver measures the body's (along the bone, twisted by its
// hinge or its side), and the bone is turned by the body bone's turn from that frame:
//
//   world_new = frame_now · frame_rest⁻¹ · world_rest
//
// then made local to its parent's new world rotation. Bones not mapped keep their rest rotation relative to their
// parent. Nothing here knows an engine: a rig is a list of bones with their rest world placement, and the result is
// each bone's new local rotation, for an adapter to set.
import { FINGERS, H } from "./landmarks";
import { JOINTS } from "./skeleton";
import type { BoneName, JointName, Joints } from "./skeleton";
import { boneFrames } from "./solve";
import type { Body } from "./solve";
import { add, conjugate, frame, normalize, qmul, rotate, sub } from "./vec";
import type { Quat, Vec3 } from "./vec";
import { nth } from "./nth";

export interface RigBone {
  readonly name: string;
  readonly parent: string | null;
  /** Where the bone is and how it is turned at rest, in the character's world (y up, facing +z). */
  readonly rest: { readonly p: Vec3; readonly q: Quat };
}

/** A character's skeleton at rest, parents before children. */
export interface Rig {
  readonly bones: readonly RigBone[];
}

export type FingerSegment = `${keyof typeof FINGERS}${1 | 2 | 3}`;

export interface RigMap {
  /** Which of the character's bones each body bone turns; a list turns several the same way (a hand made of palms). */
  readonly bones: Partial<Record<BoneName, string | readonly string[]>>;
  /** Where each of the body's joints is on the character at rest: at a bone, or offset from it (in the rig's units). */
  readonly joints: Partial<
    Record<JointName, string | { readonly node: string; readonly offset: Vec3 }>
  >;
  /** The character's finger bones: segment 1 from the knuckle, 2 and 3 toward the tip. */
  readonly fingers?: {
    readonly left?: Partial<Record<FingerSegment, string>>;
    readonly right?: Partial<Record<FingerSegment, string>>;
  };
  /** The two bones whose line runs across each hand at rest, from the little finger's side to the index's. */
  readonly palmAcross?: {
    readonly left?: readonly [string, string];
    readonly right?: readonly [string, string];
  };
}

/** The hand points each finger segment runs between. */
const SEGMENT_POINTS = (finger: FingerSegment): [number, number] => {
  const name = finger.slice(0, -1) as keyof typeof FINGERS;
  const i = Number(finger.slice(-1)) - 1;
  const chain = FINGERS[name];
  return [nth(chain, i), nth(chain, Math.min(i + 1, chain.length - 1))];
};

export class Retarget {
  private readonly byName = new Map<string, RigBone>();

  /** Each mapped bone's rest frame, and the body bone or finger segment it follows. */
  private readonly mapped = new Map<
    string,
    { rest: Quat; source: { bone: BoneName } | { side: "left" | "right"; segment: FingerSegment } }
  >();

  /** Each bone's rest rotation relative to its parent. */
  private readonly restLocal = new Map<string, Quat>();

  /** The rig's rest joints, for its proportions. */
  readonly restJoints: Partial<Joints> = {};

  constructor(
    readonly rig: Rig,
    readonly map: RigMap,
  ) {
    for (const bone2 of rig.bones) {
      this.byName.set(bone2.name, bone2);
    }
    for (const boneB of rig.bones) {
      const parent = boneB.parent ? this.byName.get(boneB.parent) : null;
      this.restLocal.set(
        boneB.name,
        parent ? qmul(conjugate(parent.rest.q), boneB.rest.q) : boneB.rest.q,
      );
    }
    const at = (name: string): Vec3 => {
      const bone = this.byName.get(name);
      if (!bone) {
        throw new Error(`the rig has no bone ${name}`);
      }
      return bone.rest.p;
    };
    for (const j of JOINTS) {
      const vec = map.joints[j];
      if (!vec) {
        continue;
      }
      this.restJoints[j] = typeof vec === "string" ? at(vec) : add(at(vec.node), vec.offset);
    }
    // Joints the map leaves out sit where their neighbours put them, so every bone has a direction.
    const JOINTSJ = this.restJoints as Record<JointName, Vec3>;
    JOINTSJ.spine ??=
      JOINTSJ.hips && JOINTSJ.neck
        ? add(JOINTSJ.hips, scaleV(sub(JOINTSJ.neck, JOINTSJ.hips), 0.35))
        : JOINTSJ.spine;
    JOINTSJ.chest ??=
      JOINTSJ.hips && JOINTSJ.neck
        ? add(JOINTSJ.hips, scaleV(sub(JOINTSJ.neck, JOINTSJ.hips), 0.7))
        : JOINTSJ.chest;
    const across = (side: "left" | "right"): Vec3 | undefined => {
      const pair = map.palmAcross?.[side];
      return pair ? normalize(sub(at(pair[1]), at(pair[0]))) : undefined;
    };
    const palmAcross = { left: across("left"), right: across("right") };
    const frames = boneFrames(JOINTSJ, {
      palmAcross: {
        ...(palmAcross.left ? { left: palmAcross.left } : {}),
        ...(palmAcross.right ? { right: palmAcross.right } : {}),
      },
    });
    for (const [bone, nodes] of Object.entries(map.bones) as [
      BoneName,
      string | readonly string[],
    ][]) {
      for (const n of typeof nodes === "string" ? [nodes] : nodes) {
        this.mapped.set(n, { rest: frames[bone], source: { bone } });
      }
    }
    for (const side of ["left", "right"] as const) {
      const fingers = map.fingers?.[side];
      if (!fingers) {
        continue;
      }
      const acr = palmAcross[side] ?? rotate(frames[`${side}Hand`], { x: 1, y: 0, z: 0 });
      for (const [segment, node] of Object.entries(fingers) as [FingerSegment, string][]) {
        // A finger bone's rest direction: toward the next bone of its finger, or its parent's direction at the tip.
        const next = Object.entries(fingers).find(
          ([text]) =>
            text.slice(0, -1) === segment.slice(0, -1) &&
            Number(text.slice(-1)) === Number(segment.slice(-1)) + 1,
        )?.[1];
        const bone = this.byName.get(node)!;
        const parent = bone.parent ? this.byName.get(bone.parent) : null;
        const dir = next
          ? sub(at(next), bone.rest.p)
          : parent
            ? sub(bone.rest.p, parent.rest.p)
            : { x: 0, y: 1, z: 0 };
        this.mapped.set(node, { rest: frame(dir, acr), source: { side, segment } });
      }
    }
  }

  /** How long the rig is from hips to neck and down the left leg, in its units: for scaling it to a person. */
  get size(): number {
    const JOINTS = this.restJoints;
    const vec = (vecA?: Vec3, vecB?: Vec3) =>
      vecA && vecB ? Math.hypot(vecA.x - vecB.x, vecA.y - vecB.y, vecA.z - vecB.z) : 0;
    return (
      vec(JOINTS.hips, JOINTS.neck) +
      vec(JOINTS.leftHip, JOINTS.leftKnee) +
      vec(JOINTS.leftKnee, JOINTS.leftAnkle)
    );
  }

  /** Each bone's new rotation relative to its parent, for the body as it is now. */
  pose(body: Body): Map<string, Quat> {
    const world = new Map<string, Quat>();
    const local = new Map<string, Quat>();
    for (const bone of this.rig.bones) {
      const parentWorld = bone.parent ? world.get(bone.parent) : undefined;
      const quat = this.mapped.get(bone.name);
      let w: Quat;
      if (quat) {
        let now: Quat | null = null;
        if ("bone" in quat.source) {
          now = body.bones[quat.source.bone];
        } else {
          const hand = body.hands[quat.source.side];
          if (hand) {
            const [valueA, valueC] = SEGMENT_POINTS(quat.source.segment);
            const across = normalize(
              sub(nth(hand.points, H.indexMcp), nth(hand.points, H.pinkyMcp)),
            );
            now = frame(sub(nth(hand.points, valueC), nth(hand.points, valueA)), across);
          }
        }
        w = now
          ? qmul(qmul(now, conjugate(quat.rest)), bone.rest.q)
          : parentWorld
            ? qmul(parentWorld, this.restLocal.get(bone.name)!)
            : bone.rest.q;
      } else {
        w = parentWorld ? qmul(parentWorld, this.restLocal.get(bone.name)!) : bone.rest.q;
      }
      world.set(bone.name, w);
      local.set(bone.name, parentWorld ? qmul(conjugate(parentWorld), w) : w);
    }
    return local;
  }
}

const scaleV = (vec: Vec3, k: number): Vec3 => ({ x: vec.x * k, y: vec.y * k, z: vec.z * k });
