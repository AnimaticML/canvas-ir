// The head and face in a clip (clip.ts): a head joint under the neck, turned as the face tracker saw the head turn (or
// with the neck, where it didn't), and each frame's expression weights by ARKit's names (face.ts), for a face rig's
// shapes.
import type { Body } from "./body";
import { FACE_SHAPES } from "./face";
import type { Proportions } from "./skeleton";
import { restPose } from "./skeleton";
import { IDENTITY, conjugate, qmul, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** How far the top of the head is above the head joint, in meters. */
const HEAD_TOP = 0.2;

/** The head joint's offset from the neck's, and where the head ends: as at rest, facing +z. */
export const headOffsets = (proportions: Proportions | undefined): { offset: Vec3; end: Vec3 } => {
  const rest = restPose(proportions);
  return { offset: sub(rest.head, rest.neck), end: v(0, HEAD_TOP, 0) };
};

/** The head's rotation relative to the neck's in each body: the face's turn where it was seen, else none. */
export const headLocals = (bodies: readonly Body[]): Quat[] =>
  bodies.map((body) => {
    const head = body.face?.head;
    return head ? qmul(conjugate(body.rotations.neck), head) : IDENTITY;
  });

/** Each body's expression weights in FACE_SHAPES' order (none where the face wasn't seen); null when none had a face. */
export const faceWeights = (bodies: readonly Body[]): number[][] | null =>
  bodies.some((body) => body.face)
    ? bodies.map((body) => FACE_SHAPES.map((shape) => body.face?.weights[shape] ?? 0))
    : null;
