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
import { REST_FRAMES } from "./bone-frames";
import { boneFrames } from "./solve";
import type { Body } from "./solve";
import { add, conjugate, frame, normalize, qmul, rotate, scale, sub } from "./vec";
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

type Side = "left" | "right";

/** What a mapped bone follows: a body bone, or a segment of a finger. */
type Source =
  { readonly bone: BoneName } | { readonly side: Side; readonly segment: FingerSegment };

/** The rest joints with the spine and the chest, when the map leaves them out, placed along the torso. */
const withTorso = (joints: Partial<Joints>): Joints => {
  const { hips, neck } = joints;
  const along = (share: number) =>
    hips && neck ? add(hips, scale(sub(neck, hips), share)) : undefined;
  const spine = joints.spine ?? along(0.35);
  const chest = joints.chest ?? along(0.7);
  return { ...joints, ...(spine ? { spine } : {}), ...(chest ? { chest } : {}) } as Joints;
};

/** The finger bone after `segment` on the same finger, if the rig has one. */
const nextSegment = (
  fingers: Partial<Record<FingerSegment, string>>,
  segment: FingerSegment,
): string | undefined =>
  fingers[`${segment.slice(0, -1)}${String(Number(segment.slice(-1)) + 1)}` as FingerSegment];

export class Retarget {
  private readonly byName = new Map<string, RigBone>();

  /** Each mapped bone's rest frame, and the body bone or finger segment it follows. */
  private readonly mapped = new Map<string, { rest: Quat; source: Source }>();

  /** Each bone's rest rotation relative to its parent. */
  private readonly restLocal = new Map<string, Quat>();

  /** The neck's frame measured on the rig at rest: the face's turn is from it (see `headOf`). */
  private readonly restNeck: Quat;

  /** The rig's rest joints, for its proportions. */
  readonly restJoints: Partial<Joints> = {};

  constructor(
    readonly rig: Rig,
    readonly map: RigMap,
  ) {
    for (const bone of rig.bones) {
      this.byName.set(bone.name, bone);
    }
    for (const bone of rig.bones) {
      const parent = bone.parent ? this.byName.get(bone.parent) : null;
      this.restLocal.set(
        bone.name,
        parent ? qmul(conjugate(parent.rest.q), bone.rest.q) : bone.rest.q,
      );
    }
    this.placeJoints();
    // Joints the map leaves out sit where their neighbours put them, so every bone has a direction.
    Object.assign(this.restJoints, withTorso(this.restJoints));
    const frames = boneFrames(this.restJoints as Joints, { palmAcross: this.palms() });
    this.restNeck = frames.neck;
    this.mapBones(frames);
    this.mapFingers("left", frames);
    this.mapFingers("right", frames);
  }

  /** The lines across the hands the map gives. */
  private palms(): { left?: Vec3; right?: Vec3 } {
    const left = this.across("left");
    const right = this.across("right");
    return { ...(left ? { left } : {}), ...(right ? { right } : {}) };
  }

  /** Where each of the body's joints is on the rig at rest, as the map places them. */
  private placeJoints(): void {
    for (const joint of JOINTS) {
      const place = this.map.joints[joint];
      if (place) {
        this.restJoints[joint] =
          typeof place === "string" ? this.at(place) : add(this.at(place.node), place.offset);
      }
    }
  }

  /** Maps the rig's bones the body's bones turn, each with the body bone's frame measured on the rig at rest. */
  private mapBones(frames: Record<BoneName, Quat>): void {
    for (const [bone, nodes] of Object.entries(this.map.bones) as [
      BoneName,
      string | readonly string[],
    ][]) {
      for (const node of typeof nodes === "string" ? [nodes] : nodes) {
        this.mapped.set(node, { rest: frames[bone], source: { bone } });
      }
    }
  }

  private bone(name: string): RigBone {
    const bone = this.byName.get(name);
    if (!bone) {
      throw new Error(`the rig has no bone ${name}`);
    }
    return bone;
  }

  private at(name: string): Vec3 {
    return this.bone(name).rest.p;
  }

  /** The line across a hand at rest, from the little finger's side to the index's, when the map gives one. */
  private across(side: Side): Vec3 | undefined {
    const pair = this.map.palmAcross?.[side];
    return pair ? normalize(sub(this.at(pair[1]), this.at(pair[0]))) : undefined;
  }

  /** Maps a hand's finger bones, each with its rest frame twisted by the line across the palm (or the hand's). */
  private mapFingers(side: Side, frames: Record<BoneName, Quat>): void {
    const fingers = this.map.fingers?.[side] ?? {};
    const across = this.across(side) ?? rotate(frames[`${side}Hand`], { x: 1, y: 0, z: 0 });
    for (const [segment, node] of Object.entries(fingers) as [FingerSegment, string][]) {
      // A finger bone's rest direction: toward the next bone of its finger, or its parent's direction at the tip.
      const bone = this.bone(node);
      const next = nextSegment(fingers, segment);
      const parent = bone.parent ? this.byName.get(bone.parent) : null;
      let direction: Vec3 = { x: 0, y: 1, z: 0 };
      if (next) {
        direction = sub(this.at(next), bone.rest.p);
      } else if (parent) {
        direction = sub(bone.rest.p, parent.rest.p);
      }
      this.mapped.set(node, { rest: frame(direction, across), source: { side, segment } });
    }
  }

  /** How long the rig is from hips to neck and down the left leg, in its units: for scaling it to a person. */
  get size(): number {
    const joints = this.restJoints;
    const between = (from?: Vec3, to?: Vec3) =>
      from && to ? Math.hypot(from.x - to.x, from.y - to.y, from.z - to.z) : 0;
    return (
      between(joints.hips, joints.neck) +
      between(joints.leftHip, joints.leftKnee) +
      between(joints.leftKnee, joints.leftAnkle)
    );
  }

  /** Each bone's new rotation relative to its parent, for the body as it is now. */
  pose(body: Body): Map<string, Quat> {
    const world = new Map<string, Quat>();
    const local = new Map<string, Quat>();
    for (const bone of this.rig.bones) {
      const parentWorld = bone.parent ? world.get(bone.parent) : undefined;
      const turned = this.worldOf(bone, body, parentWorld);
      world.set(bone.name, turned);
      local.set(bone.name, parentWorld ? qmul(conjugate(parentWorld), turned) : turned);
    }
    return local;
  }

  /**
   * A turn in the body's rest space (x the person's left, y up, z ahead) as the same turn of the rig at rest, which may
   * face another way: to turn the rig's face bones by what the face does (face-rig.ts in the playground).
   */
  inRigRest(turn: Quat): Quat {
    const across = qmul(this.restNeck, conjugate(REST_FRAMES.neck));
    return qmul(qmul(across, turn), conjugate(across));
  }

  /** The head turned as the face tracker saw it, when this is the head and it did; else null, to follow the neck. */
  private headOf(bone: RigBone, body: Body): Quat | null {
    const faceHead = body.face?.head;
    if (!faceHead || bone.name !== this.map.joints.head) {
      return null;
    }
    // The face's turn is from upright and facing the camera, as the body's neck is at rest; the rig's own rest may
    // face another way, so the turn goes from the rig's rest neck frame as the other bones' do.
    const now = qmul(faceHead, REST_FRAMES.neck);
    return qmul(qmul(now, conjugate(this.restNeck)), bone.rest.q);
  }

  /** A bone's new world rotation: turned as what it follows has turned, or kept at rest under its parent. */
  private worldOf(bone: RigBone, body: Body, parentWorld: Quat | undefined): Quat {
    const head = this.headOf(bone, body);
    if (head) {
      return head;
    }
    const mapped = this.mapped.get(bone.name);
    const now = mapped ? frameNow(mapped.source, body) : null;
    if (mapped && now) {
      return qmul(qmul(now, conjugate(mapped.rest)), bone.rest.q);
    }
    const restLocal = this.restLocal.get(bone.name);
    return parentWorld && restLocal ? qmul(parentWorld, restLocal) : bone.rest.q;
  }
}

/** The frame of what a bone follows now: the body bone's, or a finger segment's when its hand is seen. */
const frameNow = (source: Source, body: Body): Quat | null => {
  if ("bone" in source) {
    return body.bones[source.bone];
  }
  const hand = body.hands[source.side];
  if (!hand) {
    return null;
  }
  const [from, to] = SEGMENT_POINTS(source.segment);
  const across = normalize(sub(nth(hand.points, H.indexMcp), nth(hand.points, H.pinkyMcp)));
  return frame(sub(nth(hand.points, to), nth(hand.points, from)), across);
};
