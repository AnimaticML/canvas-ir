// A take recorded with a second camera in the room keeps what that camera saw (Take.other); replayed, the two are
// calibrated from the whole take at once and each frame gets its depth from both views, as live.
import { projection } from "./place-root";
import { CameraRigCalibrator } from "./rig-calibrator";
import { SETUPS } from "./setups";
import type { CameraInfo, Frame, Take, TakeOther } from "./take";
import { triangulateFrame } from "./two-view";
import type { CameraRig, View } from "./two-view-match";
import { ViewTrack } from "./view-track";

export interface TwoViewTake {
  readonly frames: readonly Frame[];
  /** The camera as calibrated: its field of view as found. */
  readonly camera: CameraInfo;
  readonly rig: CameraRig;
}

/** The field of view across, in degrees, of a pinhole with focal length `focalX` in widths of the image. */
export const fovOf = (focalX: number): number => (2 * Math.atan(0.5 / focalX) * 180) / Math.PI;

/** Each take's calibration, by the height it was made with, so a take solved again isn't calibrated again. */
const made = new WeakMap<Take, Map<number | undefined, TwoViewTake | null>>();

/** The take's frames with depth from both cameras, and its camera's field of view as calibrated; null without both. */
export const twoViewTake = (
  take: Take,
  options: { height?: number | undefined } = {},
): TwoViewTake | null => {
  if (!take.other) {
    return null;
  }
  const byHeight = made.get(take) ?? new Map<number | undefined, TwoViewTake | null>();
  made.set(take, byHeight);
  if (!byHeight.has(options.height)) {
    byHeight.set(options.height, calibrated(take, take.other, options));
  }
  return byHeight.get(options.height) ?? null;
};

const calibrated = (
  take: Take,
  other: TakeOther,
  options: { height?: number | undefined },
): TwoViewTake | null => {
  const pinhole = projection(take.camera, SETUPS[take.setup]);
  const track = new ViewTrack();
  for (const frame of other.frames) {
    if (frame.pose) {
      const view: View = { ...frame.pose, pinhole: other.pinhole, hands: frame.hands };
      track.add(frame.t, view);
    }
  }
  const paired = take.frames.flatMap((frame) => {
    const view = track.at(frame.t);
    return view ? [{ frame, pairing: { pinhole, other: view } }] : [];
  });
  const calibrator = new CameraRigCalibrator(400);
  const step = Math.max(1, Math.floor(paired.length / 400));
  paired
    .filter((_each, i) => i % step === 0)
    .forEach(({ frame, pairing }) => calibrator.add(frame, pairing));
  const rig = calibrator.calibrate(options);
  if (!rig) {
    return null;
  }
  const byFrame = new Map(paired.map((each) => [each.frame, each.pairing]));
  const frames = take.frames.map((frame) => {
    const pairing = byFrame.get(frame);
    return pairing ? triangulateFrame(rig, frame, pairing) : frame;
  });
  return { frames, camera: { ...take.camera, fov: fovOf(pinhole.focalX * rig.focal.a) }, rig };
};
