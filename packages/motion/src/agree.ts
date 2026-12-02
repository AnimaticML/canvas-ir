// Who the cameras agree to calibrate on. Each camera's first person is whoever it saw first (people.ts), and with
// several people in view two cameras can see different people first. Before the cameras are calibrated there are no
// rays to compare, but each tracker's body points are the body's own, whichever way the camera looks at it: the bends
// at the elbows, knees, shoulders and hips. The other camera's person whose bends follow this camera's first person's
// most closely, over the last moments, is who the two calibrate on.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Who } from "./people-take";
import type { Frame, SeenPose, Take, TakeOther } from "./take";
import { dot, length, sub } from "./vec";

/** Each bend: the joint, between the points either side; left and right in pairs. */
const BENDS = [
  [P.leftShoulder, P.leftElbow, P.leftWrist],
  [P.rightShoulder, P.rightElbow, P.rightWrist],
  [P.leftHip, P.leftKnee, P.leftAnkle],
  [P.rightHip, P.rightKnee, P.rightAnkle],
  [P.leftElbow, P.leftShoulder, P.leftHip],
  [P.rightElbow, P.rightShoulder, P.rightHip],
  [P.leftShoulder, P.leftHip, P.leftKnee],
  [P.rightShoulder, P.rightHip, P.rightKnee],
] as const;

/** How much each new moment counts in each person's running difference. */
const NEW = 0.1;

/** How many moments someone must be compared in before they can be agreed on. */
const LEAST = 10;

/** Someone else is agreed on, over the first person, only when their bends differ this much less. */
const CLEARER = 0.7;

const bendAt = (points: readonly (Landmark | undefined)[]): number | null => {
  const [from, at, to] = points;
  if (!from || !at || !to) {
    return null;
  }
  const [one, two] = [sub(from, at), sub(to, at)];
  const size = length(one) * length(two);
  return size > 0 ? Math.acos(Math.max(-1, Math.min(1, dot(one, two) / size))) : null;
};

/**
 * The body's bends, in radians, each left and right pair smaller first: a camera may take one side for the other.
 * Null when the tracker isn't sure of a point.
 */
export const bendsOf = (pose: SeenPose): number[] | null => {
  const bends = BENDS.map((joints) => {
    const sure = joints.every((index) => (pose.image[index]?.visibility ?? 1) >= 0.5);
    return sure ? bendAt(joints.map((index) => pose.world[index])) : null;
  });
  if (bends.some((bend) => bend === null)) {
    return null;
  }
  const all = bends as number[];
  return all.flatMap((bend, i) => {
    const pair = all[i + 1] ?? bend;
    return i % 2 === 0 ? [Math.min(bend, pair), Math.max(bend, pair)] : [];
  });
};

const differ = (own: readonly number[], theirs: readonly number[]): number =>
  own.reduce((sum, bend, i) => sum + Math.abs(bend - (theirs[i] ?? bend)), 0) / own.length;

interface Kept {
  apart: number;
  seen: number;
}

export class Agreement {
  private readonly kept = new Map<Who, Kept>();

  /** Who in the other camera is this camera's first person: its own first person until someone follows clearly closer. */
  who: Who = "main";

  /** Compares this camera's first person with everyone the other camera sees at the same moment; gives who it is. */
  note(own: SeenPose | undefined, theirs: ReadonlyMap<Who, SeenPose>): Who {
    const mine = own && bendsOf(own);
    if (!mine) {
      return this.who;
    }
    for (const [who, pose] of theirs) {
      const bends = bendsOf(pose);
      if (bends) {
        const kept = this.kept.get(who);
        const apart = differ(mine, bends);
        this.kept.set(who, {
          apart: kept ? kept.apart + (apart - kept.apart) * NEW : apart,
          seen: (kept?.seen ?? 0) + 1,
        });
      }
    }
    this.who = this.closest();
    return this.who;
  }

  private closest(): Who {
    const ready = [...this.kept].filter(([, kept]) => kept.seen >= LEAST);
    const best = ready.reduce<[Who, Kept] | null>(
      (found, each) => (!found || each[1].apart < found[1].apart ? each : found),
      null,
    );
    const current = this.kept.get(this.who);
    if (!best || !current || current.seen < LEAST) {
      return best && !current ? best[0] : this.who;
    }
    return best[1].apart < current.apart * CLEARER ? best[0] : this.who;
  }

  clear(): void {
    this.kept.clear();
    this.who = "main";
  }
}

/** How far apart in time, in ms, a frame of each camera may be to compare: their clocks aren't matched yet. */
const WITHIN = 150;

/** Everyone a camera sees in a frame, by who they are to it. */
const everyoneIn = (frame: Frame): Map<Who, SeenPose> =>
  new Map<Who, SeenPose>([
    ...(frame.pose ? [["main", frame.pose] as const] : []),
    ...(frame.people ?? []).flatMap((person) =>
      person.pose ? [[person.id, person.pose] as const] : [],
    ),
  ]);

/** The other camera's frame nearest `t`, within WITHIN. */
const nearestFrame = (frames: readonly Frame[], t: number): Frame | null => {
  const best = frames.reduce<Frame | null>(
    (found, frame) =>
      Math.abs(frame.t - t) < Math.abs((found?.t ?? Infinity) - t) ? frame : found,
    null,
  );
  return best && Math.abs(best.t - t) <= WITHIN ? best : null;
};

/** Who in the other camera's frames is the take's own person, over the whole take. */
export const agreedIn = (frames: readonly Frame[], theirs: readonly Frame[]): Who => {
  const agreement = new Agreement();
  for (const frame of frames) {
    const other = nearestFrame(theirs, frame.t);
    if (other) {
      agreement.note(frame.pose, everyoneIn(other));
    }
  }
  return agreement.who;
};

/** A camera's frames with someone else first, and its first person kept among the rest by that someone's id. */
const firstIs = (frames: readonly Frame[], who: number): Frame[] =>
  frames.map((frame) => {
    const them = frame.people?.find((person) => person.id === who);
    const rest = (frame.people ?? []).filter((person) => person.id !== who);
    const was = { id: who, ...(frame.pose ? { pose: frame.pose } : {}), hands: frame.hands };
    const kept = Object.fromEntries(
      Object.entries(frame).filter(([key]) => key !== "pose"),
    ) as Frame;
    return {
      ...kept,
      ...(them?.pose ? { pose: them.pose } : {}),
      hands: them?.hands ?? [],
      people: [...rest, was],
    };
  });

const agreedCamera = (frames: readonly Frame[], other: TakeOther): TakeOther => {
  const who = agreedIn(frames, other.frames);
  return who === "main" ? other : { ...other, frames: firstIs(other.frames, who) };
};

const agreed = new WeakMap<Take, Take>();

/**
 * The take with each other camera's frames led by whoever is the take's own person there, so the cameras are calibrated
 * on one person; as it was when every camera saw them first.
 */
export const agreedTake = (take: Take): Take => {
  const known = agreed.get(take);
  if (known) {
    return known;
  }
  const other = take.other && agreedCamera(take.frames, take.other);
  const others = take.others?.map((each) => agreedCamera(take.frames, each));
  const result = { ...take, ...(other ? { other } : {}), ...(others ? { others } : {}) };
  agreed.set(take, result);
  return result;
};
