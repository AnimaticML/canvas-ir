// The face, as the face tracker sees it (MediaPipe's face landmarker, run on the head only when it is big enough in the
// image): how far each of the 52 expression shapes is made, by ARKit's names, which most face rigs and tools use, and
// a few points of the face, enough to tell which way the head is turned and to outline the eyes and mouth.
import type { Landmark } from "./landmarks";
import { cross, fromAxes, normalize, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** The expression shapes, by ARKit's names, in the order a frame keeps their weights. MediaPipe gives all but `tongueOut`. */
export const FACE_SHAPES = [
  "browDownLeft",
  "browDownRight",
  "browInnerUp",
  "browOuterUpLeft",
  "browOuterUpRight",
  "cheekPuff",
  "cheekSquintLeft",
  "cheekSquintRight",
  "eyeBlinkLeft",
  "eyeBlinkRight",
  "eyeLookDownLeft",
  "eyeLookDownRight",
  "eyeLookInLeft",
  "eyeLookInRight",
  "eyeLookOutLeft",
  "eyeLookOutRight",
  "eyeLookUpLeft",
  "eyeLookUpRight",
  "eyeSquintLeft",
  "eyeSquintRight",
  "eyeWideLeft",
  "eyeWideRight",
  "jawForward",
  "jawLeft",
  "jawOpen",
  "jawRight",
  "mouthClose",
  "mouthDimpleLeft",
  "mouthDimpleRight",
  "mouthFrownLeft",
  "mouthFrownRight",
  "mouthFunnel",
  "mouthLeft",
  "mouthLowerDownLeft",
  "mouthLowerDownRight",
  "mouthPressLeft",
  "mouthPressRight",
  "mouthPucker",
  "mouthRight",
  "mouthRollLower",
  "mouthRollUpper",
  "mouthShrugLower",
  "mouthShrugUpper",
  "mouthSmileLeft",
  "mouthSmileRight",
  "mouthStretchLeft",
  "mouthStretchRight",
  "mouthUpperUpLeft",
  "mouthUpperUpRight",
  "noseSneerLeft",
  "noseSneerRight",
  "tongueOut",
] as const;

export type FaceShape = (typeof FACE_SHAPES)[number];

/**
 * The face mesh points a frame keeps, by MediaPipe's index, in this order: enough to turn the head and outline the
 * eyes, brows and mouth.
 */
export const FACE_POINTS = {
  forehead: 10,
  chin: 152,
  noseTip: 1,
  rightEyeOuter: 33,
  rightEyeInner: 133,
  rightEyeTop: 159,
  rightEyeBottom: 145,
  leftEyeInner: 362,
  leftEyeOuter: 263,
  leftEyeTop: 386,
  leftEyeBottom: 374,
  mouthRight: 61,
  mouthLeft: 291,
  upperLip: 13,
  lowerLip: 14,
  rightBrow: 105,
  leftBrow: 334,
  rightIris: 468,
  leftIris: 473,
} as const;

export type FacePoint = keyof typeof FACE_POINTS;

/** Each kept point's place in `FaceObservation.points`. */
export const FACE_POINT_NAMES = Object.keys(FACE_POINTS) as FacePoint[];

/** What the face tracker saw of the face in one frame. */
export interface FaceObservation {
  /** Each of FACE_SHAPES' weights, 0 to 1, in its order. */
  readonly weights: readonly number[];
  /**
   * The points FACE_POINTS names, in its order, in the whole image as the pose's are (x and y 0 to 1, z in units of the
   * image's width, away from the camera).
   */
  readonly points: readonly Landmark[];
  /** How wide the face looked, from ear to ear, in pixels. */
  readonly size: number;
}

/** A kept point, by name. */
export const facePoint = (face: FaceObservation, name: FacePoint): Landmark | undefined =>
  face.points[FACE_POINT_NAMES.indexOf(name)];

/** A point of the face in body space's axes (x right, y up, z toward the camera), in units of the image's width. */
const inBody = (point: Landmark, aspect: number): Vec3 => v(point.x, -point.y / aspect, -point.z);

/**
 * Which way the head is turned, in body space as the camera sees it (x right, y up, z toward the camera): from the eyes'
 * outer corners (its side) and forehead to chin (its up). Unturned is facing the camera, upright. `aspect` is the
 * image's width over its height. Null without the points.
 */
export const headTurn = (face: FaceObservation, aspect: number): Quat | null => {
  const at = (name: FacePoint) => {
    const point = facePoint(face, name);
    return point && inBody(point, aspect);
  };
  const [left, right, top, bottom] = [
    at("leftEyeOuter"),
    at("rightEyeOuter"),
    at("forehead"),
    at("chin"),
  ];
  if (!left || !right || !top || !bottom) {
    return null;
  }
  const side = normalize(sub(left, right));
  const ahead = normalize(cross(side, sub(top, bottom)));
  const upward = cross(ahead, side);
  return fromAxes(side, upward, ahead);
};
