// Where a calibrated camera stands as the 3D view draws it, and back: this camera at the origin looking down -z with y
// up (its frame with y and z turned round), and each other camera placed from its rig (x_B = R x_A + t). Moving,
// turning or widening a camera in the view gives the rig that places it so.
import { apply, transpose } from "./linalg";
import type { Matrix } from "./linalg";
import type { Pinhole } from "./triangulate";
import type { CameraRig } from "./two-view-match";
import { IDENTITY, dot, length, rotate, scale, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** A camera in the 3D view. */
export interface CameraPlace {
  readonly position: Vec3;
  /** Its axes in the view: across, up, and back, as it is looking down the third's opposite. */
  readonly axes: readonly [Vec3, Vec3, Vec3];
  /** Its field of view across, in degrees. */
  readonly fov: number;
  /** Its image's height over its width. */
  readonly aspect: number;
}

/** Another camera calibrated with this one: its name, its rig, and its pinhole as given. */
export interface RigPeer {
  readonly peer: string;
  readonly rig: CameraRig;
  readonly pinhole: Pinhole;
}

/** A camera to draw: this one's id is "", each other's its name. */
export interface PlacedCamera {
  readonly id: string;
  readonly place: CameraPlace;
}

/** The field of view across, in degrees, of a pinhole with focal length `focalX` in widths of the image. */
export const fovOf = (focalX: number): number => (2 * Math.atan(0.5 / focalX) * 180) / Math.PI;

/** The focal length, in widths of the image, of a pinhole with this field of view across. */
export const focalOf = (fov: number): number => 0.5 / Math.tan((fov * Math.PI) / 360);

/** From a camera's frame to the view's, and back: y and z turned round. */
const flip = (point: Vec3): Vec3 => v(point.x, -point.y, -point.z);

const rowsOf = (matrix: Matrix): [Vec3, Vec3, Vec3] => {
  const row = (i: number): Vec3 => v(matrix[i]?.[0] ?? 0, matrix[i]?.[1] ?? 0, matrix[i]?.[2] ?? 0);
  return [row(0), row(1), row(2)];
};

/** This camera, at the origin. */
export const ownPlace = (pinhole: Pinhole, rig?: CameraRig): CameraPlace => ({
  position: v(0, 0, 0),
  axes: [v(1, 0, 0), v(0, 1, 0), v(0, 0, 1)],
  fov: fovOf(pinhole.focalX * (rig?.focal.a ?? 1)),
  aspect: pinhole.aspect,
});

/** The other camera of a rig, with its own pinhole, as the view draws it. */
export const placeOf = (rig: CameraRig, pinhole: Pinhole): CameraPlace => {
  const centre = scale(apply(transpose(rig.pair.rotation), rig.pair.translation), -1);
  // B's axes in A's frame are R's rows; the view's camera looks down -z with y up, so up and back are -y and -z.
  const [across, down, ahead] = rowsOf(rig.pair.rotation);
  return {
    position: flip(centre),
    axes: [flip(across), scale(flip(down), -1), scale(flip(ahead), -1)],
    fov: fovOf(pinhole.focalX * rig.focal.b),
    aspect: pinhole.aspect,
  };
};

/** The rig with its other camera where `place` puts it, and of its field of view. */
export const rigAt = (rig: CameraRig, place: CameraPlace, pinhole: Pinhole): CameraRig => {
  const [across, upward, back] = place.axes;
  const rows = [flip(across), scale(flip(upward), -1), scale(flip(back), -1)] as const;
  const rotation = rows.map((row) => [row.x, row.y, row.z]);
  const centre = flip(place.position);
  const [first, second, third] = rows.map((row) => -dot(row, centre));
  const translation = v(first ?? 0, second ?? 0, third ?? 0);
  return {
    ...rig,
    pair: { rotation, translation },
    baseline: length(translation),
    focal: { a: rig.focal.a, b: focalOf(place.fov) / pinhole.focalX },
  };
};

/** The rig with this camera of the field of view `fov`, from its pinhole as given. */
export const withOwnFov = (rig: CameraRig, fov: number, pinhole: Pinhole): CameraRig => ({
  ...rig,
  focal: { a: focalOf(fov) / pinhole.focalX, b: rig.focal.b },
});

/** This camera and every other calibrated with it, as the view draws them. */
export const placedCameras = (
  peers: readonly RigPeer[],
  pinhole: Pinhole,
  turn: Quat = IDENTITY,
): PlacedCamera[] =>
  [
    { id: "", place: ownPlace(pinhole, peers[0]?.rig) },
    ...peers.map(({ peer, rig, pinhole: theirs }) => ({ id: peer, place: placeOf(rig, theirs) })),
  ].map(({ id, place }) => ({ id, place: turnedPlace(place, turn) }));

/**
 * A camera turned as one about this camera: as the view draws it once the body is level (level.ts), and with the
 * turn undone, as dragged there, to make its rig from.
 */
export const turnedPlace = (place: CameraPlace, turn: Quat): CameraPlace => {
  if (turn === IDENTITY) {
    return place;
  }
  const [across, upward, back] = place.axes;
  return {
    ...place,
    position: rotate(turn, place.position),
    axes: [rotate(turn, across), rotate(turn, upward), rotate(turn, back)],
  };
};

/**
 * Every rig, by the other camera's name, with one camera put where it was dragged to: another one moved, turned or
 * widened; this one widened, which changes every rig.
 */
export const correctedRigs = (
  peers: readonly RigPeer[],
  pinhole: Pinhole,
  edit: PlacedCamera,
): Map<string, CameraRig> =>
  new Map(
    peers.map(({ peer, rig, pinhole: theirs }) => {
      if (edit.id === "") {
        return [peer, withOwnFov(rig, edit.place.fov, pinhole)];
      }
      return [peer, peer === edit.id ? rigAt(rig, edit.place, theirs) : rig];
    }),
  );
