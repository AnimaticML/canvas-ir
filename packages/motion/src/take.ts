// A take: everything a tracker reported over a stretch of time, frame by frame, with the camera it came from. Takes are
// what experiments are run on: recorded once, replayed through the solver as it changes, and compared, so a change can
// be judged on the same movements every time. The video, when kept, is a file beside the take.
import type { FaceObservation } from "./face";
import type { SeenObject } from "./objects";
import type { Landmark } from "./landmarks";
import type { SetupId } from "./setups";
import type { LiveEvent } from "./take-live";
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
  /** The first person's face, when the face tracker looked for it and it was big enough to (face.ts). */
  readonly face?: FaceObservation;
  /**
   * Everyone else the pose tracker found in the image, in no lasting order, when it looks for more than one person;
   * absent when it looks for one. `People` (people.ts) sorts them into people kept from frame to frame.
   */
  readonly others?: readonly SeenPose[];
  /** Everyone else in view, sorted into people by `People` (people.ts): what a take keeps of them. */
  readonly people?: readonly OtherPerson[];
  /** The real objects found in the image, when the object detector was on (objects.ts). */
  readonly objects?: readonly SeenObject[];
}

/** Someone else in view: who they are to this camera (from 0, in the order first seen), and what was seen of them. */
export interface OtherPerson {
  readonly id: number;
  readonly pose?: SeenPose;
  readonly hands: readonly HandObservation[];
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
  /** What happened live with its calibration while recording, oldest first, at times on this take's clock. */
  readonly live?: readonly LiveEvent[];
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
