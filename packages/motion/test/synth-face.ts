// A face for tests: the kept face points (face.ts) of a head turned by `turn`, seen straight on by a camera with a
// 4:3 image, and the given expression weights.
import { FACE_POINT_NAMES, FACE_SHAPES } from "../src/face";
import type { FaceObservation, FacePoint, FaceShape } from "../src/face";
import { rotate, v } from "../src/vec";
import type { Quat, Vec3 } from "../src/vec";

export const ASPECT = 4 / 3;

/** Each kept point on an upright face looking at the camera, in units of the image's width (x right, y up, z toward it). */
const CANONICAL: Record<FacePoint, Vec3> = {
  forehead: v(0, 0.09, 0.01),
  chin: v(0, -0.1, 0.01),
  noseTip: v(0, 0, 0.04),
  rightEyeOuter: v(-0.045, 0.03, 0),
  rightEyeInner: v(-0.015, 0.03, 0.005),
  rightEyeTop: v(-0.03, 0.037, 0.005),
  rightEyeBottom: v(-0.03, 0.023, 0.005),
  leftEyeInner: v(0.015, 0.03, 0.005),
  leftEyeOuter: v(0.045, 0.03, 0),
  leftEyeTop: v(0.03, 0.037, 0.005),
  leftEyeBottom: v(0.03, 0.023, 0.005),
  mouthRight: v(-0.025, -0.05, 0.01),
  mouthLeft: v(0.025, -0.05, 0.01),
  upperLip: v(0, -0.045, 0.015),
  lowerLip: v(0, -0.055, 0.015),
  rightBrow: v(-0.03, 0.055, 0.008),
  leftBrow: v(0.03, 0.055, 0.008),
  rightIris: v(-0.03, 0.03, 0.006),
  leftIris: v(0.03, 0.03, 0.006),
};

export const faceSeen = (
  turn: Quat,
  shapes: Partial<Record<FaceShape, number>> = {},
): FaceObservation => ({
  weights: FACE_SHAPES.map((shape) => shapes[shape] ?? 0),
  points: FACE_POINT_NAMES.map((name) => {
    const at = rotate(turn, CANONICAL[name]);
    return { x: 0.5 + at.x, y: 0.4 - at.y * ASPECT, z: -at.z };
  }),
  size: 120,
});
