// A solved body: where each joint is and how sure of it, each bone's orientation and rotation, the hands, and where
// it stands from the camera. What the solver (solve.ts) gives for each frame.
import type { FaceState } from "./face-solve";
import type { FINGERS } from "./landmarks";
import type { BoneName, JointName, Proportions } from "./skeleton";
import type { Quat, Vec3 } from "./vec";

export type JointSource = "seen" | "held" | "assumed";

export interface JointState {
  /** Where the joint is, in body space (see skeleton.ts). */
  readonly p: Vec3;
  readonly confidence: number;
  readonly source: JointSource;
}

export interface HandState {
  readonly side: "left" | "right";
  /** The 21 hand joints in body space, at this person's hand size. */
  readonly points: readonly Vec3[];
  /** How far apart the thumb and index tips are, over the hand's length: about 0.1 pinched, 1 or more open. */
  readonly pinch: number;
  /** How bent each finger is, 0 straight to 1 curled. */
  readonly curl: Readonly<Record<keyof typeof FINGERS, number>>;
}

export interface Body {
  readonly t: number;
  readonly joints: Readonly<Record<JointName, JointState>>;
  /** Each bone's orientation in body space: its y axis along the bone, its x axis its hinge or its side. */
  readonly bones: Readonly<Record<BoneName, Quat>>;
  /** Each bone's rotation from its rest orientation, in body space: what turns a character's bone from its rest pose. */
  readonly rotations: Readonly<Record<BoneName, Quat>>;
  /** Each bone's orientation relative to its parent bone's. */
  readonly local: Readonly<Record<BoneName, Quat>>;
  /** Where the middle of the hips is from the camera, in meters (x right, y up, z toward the viewer), when it can be told. */
  readonly root: Vec3 | null;
  readonly hands: { readonly left?: HandState; readonly right?: HandState };
  readonly proportions: Proportions;
  /** Whether a body was seen in this frame at all. */
  readonly seen: boolean;
  /** The face, when the face tracker saw it (face-solve.ts). */
  readonly face?: FaceState;
}
