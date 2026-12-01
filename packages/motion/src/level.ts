// Level with the floor. A camera tilted on its stand sees the person tilted in its image. The body tracker's own world
// points already come out upright (it has learnt which way people stand), but where the body sits in the room, and the
// depth met from two cameras, are in the camera's tilted frame. Where the camera says which way is up (a phone's
// motion sensor, `CameraInfo.up`), the solver places the body with its rays turned level, and points met by
// triangulation are turned level before solving; the body comes out level and the camera tilted.
import type { Landmark } from "./landmarks";
import { IDENTITY, axisAngle, conjugate, cross, length, normalize, rotate, scale, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** Further from level than this, in degrees, is taken to be a wrong reading rather than a tilted camera. */
const MOST = 60;

/** The turn, in body space (x right, y up, z toward the camera), that makes `up` (in the camera's frame) straight up. */
export const levelTurn = (upward: Vec3 | undefined): Quat => {
  if (!upward || !(length(upward) > 0)) {
    return IDENTITY;
  }
  const inBody = normalize(v(upward.x, -upward.y, -upward.z));
  const axis = cross(inBody, v(0, 1, 0));
  const sin = length(axis);
  const angle = Math.atan2(sin, inBody.y);
  return sin < 1e-9 || angle > (MOST * Math.PI) / 180
    ? IDENTITY
    : axisAngle(scale(axis, 1 / sin), angle);
};

/** A landmark in the camera's axes (y down, z away) turned as `turn` turns body space. */
export const turnedLandmark = (landmark: Landmark, turn: Quat): Landmark => {
  const turned = rotate(turn, v(landmark.x, -landmark.y, -landmark.z));
  return { ...landmark, x: turned.x, y: -turned.y, z: -turned.z };
};

/** Landmarks in the camera's axes turned level. */
export const levelLandmarks = (landmarks: readonly Landmark[], turn: Quat): Landmark[] =>
  turn === IDENTITY ? [...landmarks] : landmarks.map((landmark) => turnedLandmark(landmark, turn));

/** A point in body space with the turn undone. */
export const unlevel = (point: Vec3, turn: Quat): Vec3 =>
  turn === IDENTITY ? point : rotate(conjugate(turn), point);
