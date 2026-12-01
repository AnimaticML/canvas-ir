// What a scripted take really was at each moment, to score what was solved from it against.
import { H } from "./landmarks";
import { nth } from "./nth";
import { boneFrames } from "./solve";
import type { BoneName, Joints } from "./skeleton";
import { normalize, sub } from "./vec";
import type { Quat, Vec3 } from "./vec";

export type Hands = { left: Vec3[]; right: Vec3[] };

/** The body at one moment of a script: its joints, hands and where it is. */
export interface Posed {
  readonly joints: Joints;
  readonly hands: Hands;
  readonly root: Vec3;
}

/** The body as it really was at one moment: its joints in body space and its bones' frames. */
export interface Truth {
  readonly joints: Joints;
  readonly bones: Record<BoneName, Quat>;
  readonly root: Vec3;
  /** Each hand's 21 points in body space. */
  readonly hands: { readonly left: readonly Vec3[]; readonly right: readonly Vec3[] };
}

/** The truth of a moment: the joints, the bones' frames with the head and palms turned as they really are, the hands. */
export const truthOf = (pose: Posed): Truth => {
  const { joints, hands } = pose;
  const across = (side: "left" | "right") =>
    normalize(sub(nth(hands[side], H.indexMcp), nth(hands[side], H.pinkyMcp)));
  const bones = boneFrames(joints, {
    headLeft: normalize(sub(joints.leftShoulder, joints.rightShoulder)),
    palmAcross: { left: across("left"), right: across("right") },
  });
  return { joints, bones, root: pose.root, hands };
};
