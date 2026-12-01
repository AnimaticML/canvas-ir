// A take recorded with a second camera in the room keeps what that camera saw (Take.other); replayed, the two are
// calibrated from the whole take at once and each frame gets its depth from both views, as live.
import { projection } from "./place-root";
import { CameraRigCalibrator } from "./rig-calibrator";
import type { CalibrateOptions } from "./rig-calibrator";
import { SETUPS } from "./setups";
import type { CameraInfo, Frame, Take, TakeOther } from "./take";
import { triangulateFrame } from "./two-view";
import type { Pinhole } from "./triangulate";
import { offsetOf } from "./two-view-offset";
import type { CameraRig, Pairing, View } from "./two-view-match";
import { ViewTrack } from "./view-track";

export interface TwoViewTake {
  readonly frames: readonly Frame[];
  /** The camera as calibrated: its field of view as found. */
  readonly camera: CameraInfo;
  readonly rig: CameraRig;
  /** What was added to this camera's times for the same moment in the other's, in ms (two-view-offset.ts). */
  readonly offset: number;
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

/** Camera B's views over the take, on its clock. */
const trackOf = (other: TakeOther): ViewTrack => {
  const track = new ViewTrack();
  for (const frame of other.frames) {
    if (frame.pose) {
      const view: View = { ...frame.pose, pinhole: other.pinhole, hands: frame.hands };
      track.add(frame.t, view);
    }
  }
  return track;
};

interface Paired {
  readonly frame: Frame;
  readonly pairing: Pairing;
}

/** Each of A's frames with B's view `offset` ms later, where B has one. */
const pairedAt = (
  frames: readonly Frame[],
  search: { pinhole: Pinhole; track: ViewTrack },
  offset: number,
) =>
  frames.flatMap((frame): Paired[] => {
    const view = search.track.at(frame.t + offset);
    return view ? [{ frame, pairing: { pinhole: search.pinhole, other: view } }] : [];
  });

/** The rig from at most 400 of the paired frames, spread over the take. */
const rigFrom = (paired: readonly Paired[], options: CalibrateOptions): CameraRig | null => {
  const calibrator = new CameraRigCalibrator(400);
  const step = Math.max(1, Math.floor(paired.length / 400));
  paired
    .filter((_each, i) => i % step === 0)
    .forEach(({ frame, pairing }) => calibrator.add(frame, pairing));
  return calibrator.calibrate(options);
};

/**
 * Calibrates from the frames as stamped, finds how far apart the cameras' clocks are for what they see, and when that
 * is more than a few ms, pairs the frames again at that offset and calibrates again from them.
 */
const calibrated = (
  take: Take,
  other: TakeOther,
  options: { height?: number | undefined },
): TwoViewTake | null => {
  const search = {
    frames: take.frames,
    pinhole: projection(take.camera, SETUPS[take.setup]),
    track: trackOf(other),
  };
  const first = rigFrom(pairedAt(take.frames, search, 0), options);
  if (!first) {
    return null;
  }
  const offset = offsetOf(first, search);
  const paired = pairedAt(take.frames, search, offset);
  const rig = offset === 0 ? first : (rigFrom(paired, { ...options, focal: first.focal }) ?? first);
  const byFrame = new Map(paired.map((each) => [each.frame, each.pairing]));
  const frames = take.frames.map((frame) => {
    const pairing = byFrame.get(frame);
    return pairing ? triangulateFrame(rig, frame, pairing) : frame;
  });
  const camera = { ...take.camera, fov: fovOf(search.pinhole.focalX * rig.focal.a) };
  return { frames, camera, rig, offset };
};
