// A take: everything a tracker reported over a stretch of time, frame by frame, with the camera it came from. Takes are
// what experiments are run on: recorded once, replayed through the solver as it changes, and compared, so a change can
// be judged on the same movements every time. The video, when kept, is a file beside the take.
import type { Landmark } from "./landmarks";
import type { SetupId } from "./setups";
import { nth } from "./nth";

export interface HandObservation {
  /** Which of the person's hands, when the tracker or the body says; the tracker's own guess can be mirrored. */
  readonly side: "left" | "right" | null;
  readonly score: number;
  readonly image: readonly Landmark[];
  /** In meters, around the hand's own middle, axes as the image's (x right, y down, z away). */
  readonly world: readonly Landmark[];
}

export interface Frame {
  /** Milliseconds from the start of the take. */
  readonly t: number;
  readonly pose?: {
    readonly image: readonly Landmark[];
    /** In meters, around the middle of the hips, axes as the image's (x right, y down, z away from the camera). */
    readonly world: readonly Landmark[];
  };
  readonly hands: readonly HandObservation[];
  /**
   * Everyone else the pose tracker found in the image, in no lasting order, when it looks for more than one person;
   * absent when it looks for one. `People` (people.ts) sorts them into people kept from frame to frame.
   */
  readonly others?: readonly SeenPose[];
}

/** One person's body as the pose tracker reports it. */
export interface SeenPose {
  readonly image: readonly Landmark[];
  /** In meters, around the middle of the hips, axes as the image's (x right, y down, z away from the camera). */
  readonly world: readonly Landmark[];
}

export interface CameraInfo {
  /** The image's size in pixels. */
  readonly width: number;
  readonly height: number;
  /** Which way the camera faces: toward the person holding it, away, or not known. */
  readonly facing: "user" | "environment" | "unknown";
  /** The field of view across the image, in degrees, when known. */
  readonly fov?: number;
  /** Whether the image was shown mirrored, as a selfie view is. The landmarks are always of the image as captured. */
  readonly mirrored?: boolean;
  /** Which way is up, in the camera's frame (x right, y down, z ahead), when the device's motion sensor says (level.ts). */
  readonly up?: { readonly x: number; readonly y: number; readonly z: number };
}

/** A small picture of what the camera saw, kept in the take so the movement can be seen without the video. */
export interface TakeImage {
  readonly t: number;
  /** A data URL, usually a small JPEG. */
  readonly src: string;
}

/**
 * What was being done over a stretch of the take, in words: said by the person while recording, or added afterwards
 * by whoever watched it (a person, or a model looking at the images). It is the truth the solve is checked against.
 */
export interface TakeLabel {
  /** From when, and until when, in milliseconds; open-ended labels run to the next label or the end. */
  readonly t0: number;
  readonly t1?: number;
  readonly text: string;
  readonly by?: "person" | "watcher";
}

/**
 * A mark drawn on the image at a moment: a box around something, a line or an arrow showing a movement, a word.
 * Points are in the image's own units, 0 to 1 across and down.
 */
export interface TakeMark {
  readonly t0: number;
  readonly t1?: number;
  readonly kind: "box" | "line" | "arrow" | "text";
  readonly points: readonly (readonly [number, number])[];
  readonly text?: string;
  readonly color?: string;
}

/** Where a take sits on a room's shared clock (see packages/rooms), so takes from several cameras line up. */
export interface TakeSync {
  /** The room the cameras recorded in. */
  readonly room: string;
  /** This camera's name in the room. */
  readonly peer: string;
  /** The server's clock, in ms, at the take's t = 0. */
  readonly start: number;
  /** How far `start` may be off, in ms: half the quickest ping's round trip. */
  readonly accuracy: number;
}

export interface Take {
  readonly version: 1;
  readonly name: string;
  readonly setup: SetupId;
  readonly camera: CameraInfo;
  /** When it was recorded, as an ISO date. */
  readonly created: string;
  /** What the person was asked to do or did, for finding it again. */
  readonly notes?: string;
  /** The video recorded with it, by file name, when there is one. */
  readonly video?: string;
  readonly frames: readonly Frame[];
  readonly images?: readonly TakeImage[];
  readonly labels?: readonly TakeLabel[];
  readonly marks?: readonly TakeMark[];
  /** When it was recorded in a room with other cameras. */
  readonly sync?: TakeSync;
  /** What a second camera in the room saw meanwhile, for depth from both (two-view-take.ts). */
  readonly other?: TakeOther;
  /** What any further cameras in the room saw, with three or more. */
  readonly others?: readonly TakeOther[];
}

/** A second camera's frames, their times on this take's clock, and its pinhole (see triangulate.ts). */
export interface TakeOther {
  /** Its name in the room. */
  readonly peer?: string;
  readonly pinhole: { readonly focalX: number; readonly aspect: number };
  readonly frames: readonly Frame[];
}

/** What to add to a time in `other` for the same moment in `take`, when both were recorded in one room; else null. */
export const offsetBetween = (take: Take, other: Take): number | null =>
  take.sync && other.sync?.room === take.sync.room ? other.sync.start - take.sync.start : null;

/** The labels in force at `t`. */
export const labelsAt = (take: Take, t: number): TakeLabel[] => {
  const labels = [...(take.labels ?? [])].sort((labelA, labelB) => labelA.t0 - labelB.t0);
  // An open-ended label runs until the next one by the same hand.
  const end = (label: TakeLabel, i: number) =>
    label.t1 ??
    labels.slice(i + 1).find((n) => (n.by ?? "person") === (label.by ?? "person"))?.t0 ??
    Infinity;
  return labels.filter((label, i) => label.t0 <= t && t < end(label, i));
};

/** The image nearest before `t`, if the take has images. */
export const imageAt = (take: Take, t: number): TakeImage | undefined => {
  const images = take.images;
  if (!images?.length) {
    return undefined;
  }
  let low = 0;
  let high = images.length - 1;
  while (low < high) {
    const value = (low + high + 1) >> 1;
    if (nth(images, value).t <= t) {
      low = value;
    } else {
      high = value - 1;
    }
  }
  return images[low];
};

export const duration = (take: Take): number =>
  take.frames.length ? nth(take.frames, take.frames.length - 1).t : 0;

/** The index of the last frame at or before `t`, or 0. */
export const frameIndexAt = (take: Take, t: number): number => {
  const frames = take.frames;
  let low = 0;
  let high = frames.length - 1;
  if (high < 0 || t <= nth(frames, 0).t) {
    return 0;
  }
  while (low < high) {
    const value = (low + high + 1) >> 1;
    if (nth(frames, value).t <= t) {
      low = value;
    } else {
      high = value - 1;
    }
  }
  return low;
};

export const frameAt = (take: Take, t: number): Frame | undefined =>
  take.frames[frameIndexAt(take, t)];

const round = (n: number, places: number): number => {
  const k = 10 ** places;
  return Math.round(n * k) / k;
};

const pack = (landmark: Landmark, places: number): number[] => {
  const out = [round(landmark.x, places), round(landmark.y, places), round(landmark.z, places)];
  if (landmark.visibility !== undefined) {
    out.push(round(landmark.visibility, 3));
  }
  return out;
};

const unpack = (values: readonly number[]): Landmark =>
  values.length > 3
    ? { x: nth(values, 0), y: nth(values, 1), z: nth(values, 2), visibility: nth(values, 3) }
    : { x: nth(values, 0), y: nth(values, 1), z: nth(values, 2) };

/** Image landmarks to a hundred-thousandth of the image, world ones to a tenth of a millimeter. */
const packLandmarks = (seen: { image: readonly Landmark[]; world: readonly Landmark[] }) => ({
  image: seen.image.map((landmark) => pack(landmark, 5)),
  world: seen.world.map((landmark) => pack(landmark, 4)),
});

/** A frame as short arrays of rounded numbers, as a take is saved and as cameras in a room share what they see. */
export const packFrame = (frame: Frame) => ({
  t: round(frame.t, 1),
  ...(frame.pose ? { pose: packLandmarks(frame.pose) } : {}),
  hands: frame.hands.map((hand) => ({
    side: hand.side,
    score: round(hand.score, 3),
    ...packLandmarks(hand),
  })),
});

const packOther = (other: TakeOther) => ({ ...other, frames: other.frames.map(packFrame) });

/** A take as JSON text, its landmarks as short arrays rounded to a tenth of a millimeter or a hundred-thousandth of the image. */
export const saveTake = (take: Take): string =>
  JSON.stringify({
    ...take,
    frames: take.frames.map(packFrame),
    ...(take.other ? { other: packOther(take.other) } : {}),
    ...(take.others ? { others: take.others.map(packOther) } : {}),
  });

type PackedFrame = ReturnType<typeof packFrame>;

/** A frame from `packFrame`'s arrays; older takes may have no hands. */
export const unpackFrame = (
  frame: Omit<PackedFrame, "hands"> & { hands?: PackedFrame["hands"] },
): Frame => ({
  t: frame.t,
  ...(frame.pose
    ? { pose: { image: frame.pose.image.map(unpack), world: frame.pose.world.map(unpack) } }
    : {}),
  hands: (frame.hands ?? []).map((hand) => ({
    side: hand.side,
    score: hand.score,
    image: hand.image.map(unpack),
    world: hand.world.map(unpack),
  })),
});

type PackedOther = Omit<TakeOther, "frames"> & { frames: PackedFrame[] };

const unpackOther = (other: PackedOther): TakeOther => ({
  ...other,
  frames: other.frames.map(unpackFrame),
});

/** Reads a take saved by `saveTake`. Throws on anything that isn't one. */
export const loadTake = (text: string): Take => {
  const raw = JSON.parse(text) as { version?: number; frames?: unknown[] } & Record<
    string,
    unknown
  >;
  if (raw.version !== 1 || !Array.isArray(raw.frames)) {
    throw new Error("not a motion take");
  }
  const frames = (raw.frames as PackedFrame[]).map(unpackFrame);
  const other = raw.other as PackedOther | undefined;
  const others = raw.others as PackedOther[] | undefined;
  return {
    ...(raw as unknown as Take),
    frames,
    ...(other ? { other: unpackOther(other) } : {}),
    ...(others ? { others: others.map(unpackOther) } : {}),
  };
};
