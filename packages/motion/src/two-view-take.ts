// A take recorded with other cameras in the room keeps what they saw (Take.other, Take.others); replayed, this camera
// is calibrated with each of them from the whole take at once and each frame gets its depth from all of them, as live.
import { fovOf } from "./camera-place";
import type { RigPeer } from "./camera-place";
import { projection } from "./place-root";
import { CameraRigCalibrator } from "./rig-calibrator";
import type { CalibrateOptions } from "./rig-calibrator";
import { SETUPS } from "./setups";
import type { CameraInfo, Frame, Take, TakeOther } from "./take";
import { agreedTake } from "./agree";
import { namedCameras } from "./people-take";
import { triangulateMany } from "./two-view";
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
  /** How many cameras were calibrated together, this one with them. */
  readonly cameras: number;
  /** Each other camera calibrated with this one: its name, its rig, and its pinhole as given. */
  readonly peers: readonly RigPeer[];
}

export interface TwoViewOptions {
  readonly height?: number | undefined;
  /** Rigs to use in place of the ones found, by the other camera's name: as corrected by hand. */
  readonly rigs?: ReadonlyMap<string, CameraRig> | undefined;
}

/** Each take's calibration, by the height it was made with, so a take solved again isn't calibrated again. */
const made = new WeakMap<Take, Map<number | undefined, TwoViewTake | null>>();

/**
 * The take's frames with depth from every camera, and its camera's field of view as calibrated; null without another.
 * With rigs corrected by hand, the frames are met again with them.
 */
export const twoViewTake = (take: Take, options: TwoViewOptions = {}): TwoViewTake | null => {
  const found = foundFor(take, options.height);
  return found && options.rigs?.size ? corrected(take, found, options.rigs) : found;
};

/** The take's calibration with the height given, made the first time it is asked for. */
const foundFor = (take: Take, height: number | undefined): TwoViewTake | null => {
  if (!take.other) {
    return null;
  }
  const byHeight = made.get(take) ?? new Map<number | undefined, TwoViewTake | null>();
  made.set(take, byHeight);
  if (!byHeight.has(height)) {
    byHeight.set(height, calibrated(take, { height }));
  }
  return byHeight.get(height) ?? null;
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

/** One other camera, calibrated with this one, its offset found, and its views over the take. */
interface Calibrated extends RigPeer {
  readonly offset: number;
  readonly track: ViewTrack;
}

/**
 * Calibrates with one other camera from the frames as stamped, finds how far apart the cameras' clocks are for what
 * they see, and when that is more than a few ms, pairs the frames again at that offset and calibrates again.
 */
const calibratedWith = (
  take: Take,
  other: TakeOther,
  options: { height?: number | undefined },
): Calibrated | null => {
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
  const again =
    offset === 0
      ? null
      : rigFrom(pairedAt(take.frames, search, offset), { ...options, focal: first.focal });
  const rig = again ?? first;
  return { peer: other.peer ?? "", rig, pinhole: other.pinhole, offset, track: search.track };
};

/** Each of the take's frames from every camera that sees it, and the camera's field of view from the first rig. */
const met = (take: Take, peers: readonly Calibrated[]): TwoViewTake | null => {
  const first = peers[0];
  if (!first) {
    return null;
  }
  const pinhole = projection(take.camera, SETUPS[take.setup]);
  const seenAt = (frame: Frame) =>
    peers.flatMap(({ rig, offset, track }) => {
      const other = track.at(frame.t + offset);
      return other ? [{ rig, other }] : [];
    });
  const frames = take.frames.map((frame) =>
    triangulateMany(frame, { pinhole, up: take.camera.up }, seenAt(frame)),
  );
  const camera = { ...take.camera, fov: fovOf(pinhole.focalX * first.rig.focal.a) };
  return {
    frames,
    camera,
    rig: first.rig,
    offset: first.offset,
    cameras: peers.length + 1,
    peers: peers.map(({ peer, rig, pinhole: own }) => ({ peer, rig, pinhole: own })),
  };
};

/** The tracks each calibration was found with, so frames can be met again with rigs corrected by hand. */
const tracks = new WeakMap<TwoViewTake, readonly Calibrated[]>();

/** The take calibrated with every other camera that calibrates, each frame from all of them that see it. */
const calibrated = (take: Take, options: TwoViewOptions): TwoViewTake | null => {
  // Each other camera's frames led by whoever this camera's first person is there.
  const peers = namedCameras(agreedTake(take)).flatMap(
    (other) => calibratedWith(take, other, options) ?? [],
  );
  const found = met(take, peers);
  if (found) {
    tracks.set(found, peers);
  }
  return found;
};

/** The take met again with some of its rigs corrected. */
const corrected = (
  take: Take,
  found: TwoViewTake,
  rigs: ReadonlyMap<string, CameraRig>,
): TwoViewTake | null => {
  const peers = (tracks.get(found) ?? []).map((peer) => ({
    ...peer,
    rig: rigs.get(peer.peer) ?? peer.rig,
  }));
  const again = met(take, peers);
  if (again) {
    tracks.set(again, peers);
  }
  return again;
};

/** Each other camera as calibrated: its name, rig and pinhole, and what is added to this camera's times for its own. */
export const calibrationOf = (found: TwoViewTake): readonly (RigPeer & { offset: number })[] =>
  tracks.get(found) ?? [];

/** A rig without the limb lengths of the person it was calibrated with. */
const withoutLengths = (rig: CameraRig): CameraRig => ({
  pair: rig.pair,
  baseline: rig.baseline,
  inliers: rig.inliers,
  focal: rig.focal,
  stretch: rig.stretch,
});

/**
 * A take of someone else in view (people-take.ts) met with the cameras as calibrated for the take's own person, so it
 * isn't calibrated again; without that person's limb lengths.
 */
export const twoViewWith = (take: Take, found: TwoViewTake): TwoViewTake | null => {
  const cameras = namedCameras(take);
  const peers = (tracks.get(found) ?? []).flatMap((peer) => {
    const other = cameras.find((camera) => camera.peer === peer.peer);
    return other ? [{ ...peer, rig: withoutLengths(peer.rig), track: trackOf(other) }] : [];
  });
  return met(take, peers);
};

/**
 * A take's rig with one other camera fitted again from where it was put by hand: its fields of view kept, and its
 * place and turn fitted from there, so a rough correction is made exact; null when it doesn't fit.
 */
export const refinedRig = (
  take: Take,
  options: TwoViewOptions,
  start: RigPeer,
): CameraRig | null => {
  const found = foundFor(take, options.height);
  const peer = found && tracks.get(found)?.find((each) => each.peer === start.peer);
  if (!peer) {
    return null;
  }
  const search = { pinhole: projection(take.camera, SETUPS[take.setup]), track: peer.track };
  const paired = pairedAt(take.frames, search, peer.offset);
  return rigFrom(paired, { height: options.height, focal: start.rig.focal, from: start.rig.pair });
};
