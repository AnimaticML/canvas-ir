// One body from several cameras. Each camera's solver gives a body in its own body space, whose axes are that
// camera's turned upright, so two cameras' bodies differ by a turn about the vertical. That turn is learned from the
// line across the shoulders (and hips) whenever both cameras see them, and kept as a running average; a body turned by
// it is in the other camera's space, and then each bone is taken from the camera that sees it best, or blended where
// both see it.
import type { Body, HandState, JointSource, JointState } from "./body";
import { rotationsOf } from "./body-of";
import { BONES, BONE_NAMES, JOINTS } from "./skeleton";
import type { BoneName, JointName } from "./skeleton";
import { add, axisAngle, qmul, rotate, scale, slerp, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** How much a joint counts, by how it was known. */
const TRUST: Readonly<Record<JointSource, number>> = { seen: 1, held: 0.25, assumed: 0.02 };

const RANK: Readonly<Record<JointSource, number>> = { seen: 2, held: 1, assumed: 0 };

const weightOf = (joint: JointState): number =>
  TRUST[joint.source] * Math.max(0.05, joint.confidence);

const VERTICAL = v(0, 1, 0);

/**
 * Which way the person's left points across the floor, as an angle in body space: from the shoulders, and the hips
 * too when they are seen (a desk camera seldom sees them). Null unless the shoulders are seen.
 */
export const headingOf = (body: Body): number | null => {
  const { leftHip, rightHip, leftShoulder, rightShoulder } = body.joints;
  if (leftShoulder.source !== "seen" || rightShoulder.source !== "seen") {
    return null;
  }
  const shoulders = sub(leftShoulder.p, rightShoulder.p);
  const hipsSeen = leftHip.source === "seen" && rightHip.source === "seen";
  const across = hipsSeen ? add(shoulders, sub(leftHip.p, rightHip.p)) : shoulders;
  return Math.hypot(across.x, across.z) < 0.05 ? null : Math.atan2(across.z, across.x);
};

const turnHand = (hand: HandState | undefined, turn: Quat): HandState | undefined =>
  hand && { ...hand, points: hand.points.map((point) => rotate(turn, point)) };

const mapRecord = <K extends string, A, B>(record: Readonly<Record<K, A>>, run: (value: A) => B) =>
  Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, run(value as A)]),
  ) as Record<K, B>;

/** The body turned by `yaw` radians about the vertical: into another camera's body space. */
export const turnBody = (body: Body, yaw: number): Body => {
  const turn = axisAngle(VERTICAL, yaw);
  const bones = mapRecord(body.bones, (bone: Quat) => qmul(turn, bone));
  const left = turnHand(body.hands.left, turn);
  const right = turnHand(body.hands.right, turn);
  return {
    ...body,
    joints: mapRecord(body.joints, (joint: JointState) => ({ ...joint, p: rotate(turn, joint.p) })),
    bones,
    ...rotationsOf(bones),
    hands: { ...(left ? { left } : {}), ...(right ? { right } : {}) },
  };
};

/** The turn from one camera's body space to another's, learned frame by frame and smoothed. */
export class ViewAlignment {
  private sum = { cos: 0, sin: 0 };

  private samples = 0;

  constructor(private readonly keep = 0.9) {}

  /** Learns from one moment both cameras saw: `remote` turned by `yaw` should face as `local` does. */
  update(local: Body, remote: Body): void {
    const here = headingOf(local);
    const there = headingOf(remote);
    if (here === null || there === null) {
      return;
    }
    const turn = there - here;
    const keep = this.samples === 0 ? 0 : this.keep;
    this.sum = {
      cos: keep * this.sum.cos + (1 - keep) * Math.cos(turn),
      sin: keep * this.sum.sin + (1 - keep) * Math.sin(turn),
    };
    this.samples += 1;
  }

  /** The turn in radians, or null before both cameras have seen the shoulders together. */
  get yaw(): number | null {
    return this.samples === 0 ? null : Math.atan2(this.sum.sin, this.sum.cos);
  }

  get seen(): number {
    return this.samples;
  }
}

/** How well a body knows a bone: the lesser of its two ends. */
const boneWeight = (body: Body, bone: BoneName): number => {
  const [from, to] = BONES[bone];
  return Math.min(weightOf(body.joints[from]), weightOf(body.joints[to]));
};

const blendBone = (bodies: readonly Body[], bone: BoneName): Quat => {
  let total = 0;
  let turn: Quat | null = null;
  for (const body of bodies) {
    const weight = boneWeight(body, bone);
    turn =
      turn === null
        ? body.bones[bone]
        : slerp(turn, body.bones[bone], weight / (total + weight || 1));
    total += weight;
  }
  return turn ?? { x: 0, y: 0, z: 0, w: 1 };
};

const blendJoint = (bodies: readonly Body[], name: JointName): JointState => {
  const states = bodies.map((body) => body.joints[name]);
  const total = states.reduce((sum, state) => sum + weightOf(state), 0);
  const at = states.reduce<Vec3>(
    (sum, state) => add(sum, scale(state.p, weightOf(state) / total)),
    v(0, 0, 0),
  );
  const best = states.reduce((top, state) => (RANK[state.source] > RANK[top.source] ? state : top));
  return {
    p: at,
    confidence: Math.max(...states.map((state) => state.confidence)),
    source: best.source,
  };
};

const bestHand = (bodies: readonly Body[], side: "left" | "right"): HandState | undefined => {
  const wrist = side === "left" ? "leftWrist" : "rightWrist";
  const holding = bodies.filter((body) => body.hands[side]);
  const best = holding.reduce<Body | undefined>(
    (top, body) =>
      top && weightOf(top.joints[wrist]) >= weightOf(body.joints[wrist]) ? top : body,
    undefined,
  );
  return best?.hands[side];
};

/** One body from `local` and others already turned into its space: each bone and joint weighted by how well it was seen. */
export const fuseBodies = (local: Body, others: readonly Body[]): Body => {
  const bodies = [local, ...others];
  const bones = Object.fromEntries(
    BONE_NAMES.map((bone) => [bone, blendBone(bodies, bone)]),
  ) as Record<BoneName, Quat>;
  const joints = Object.fromEntries(
    JOINTS.map((name) => [name, blendJoint(bodies, name)]),
  ) as Record<JointName, JointState>;
  const left = bestHand(bodies, "left");
  const right = bestHand(bodies, "right");
  return {
    ...local,
    joints,
    bones,
    ...rotationsOf(bones),
    hands: { ...(left ? { left } : {}), ...(right ? { right } : {}) },
    seen: bodies.some((body) => body.seen),
  };
};
