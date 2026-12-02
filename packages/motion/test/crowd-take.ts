// The two-camera take with two more people beside its own: one either side of them, a little behind, each moving as
// the take's person did a moment earlier. Camera B finds them in the other order, and finds a third person far off
// that camera A never sees. `firstSwapped` makes camera B see one of the others first.
import type { OtherPerson, Take } from "../src/take";
import { add, v } from "../src/vec";
import type { Vec3 } from "../src/vec";
import { inA, inB, seenBy, twoCameraTake } from "./two-camera-take";

/** Where each other person stands from the take's own, in camera A's frame, and how many frames behind them they move. */
const BESIDE = [
  { shift: v(0.9, 0, 0.4), behind: 3 },
  { shift: v(-0.9, 0, 0.4), behind: 7 },
] as const;

/** Where camera B sees the person it alone sees, from the take's own, and how many frames behind them they move. */
const FAR = { shift: v(2.5, 0, 3), behind: 12 };

export const crowdTake = (): { take: Take; truth: Vec3[][] } => {
  const { take, joints } = twoCameraTake();
  const truth = BESIDE.map(() => [] as Vec3[]);
  const movedBy = (body: Record<string, Vec3> | undefined, shift: Vec3) =>
    Object.fromEntries(
      Object.entries(body ?? {}).map(([joint, point]) => [joint, add(point, shift)]),
    );
  const people = (i: number, camera: (point: Vec3) => Vec3): OtherPerson[] =>
    BESIDE.map(({ shift, behind }, id) => {
      const moved = movedBy(joints[Math.max(0, i - behind)], shift);
      if (camera === inA) {
        truth[id]?.push(moved.hips ?? v(0, 0, 0));
      }
      return { id, pose: seenBy(camera, { joints: moved, hand: [] }).pose, hands: [] };
    });
  const frames = take.frames.map((frame, i) => ({ ...frame, people: people(i, inA) }));
  const theirs = (take.other?.frames ?? []).map((frame, i) => {
    const [first, second] = people(i, inB);
    const far = seenBy(inB, {
      joints: movedBy(joints[Math.max(0, i - FAR.behind)], FAR.shift),
      hand: [],
    }).pose;
    const swapped =
      first && second
        ? [
            { ...second, id: 0 },
            { ...first, id: 1 },
          ]
        : [];
    return { ...frame, people: [...swapped, { id: 2, pose: far, hands: [] }] };
  });
  const other = take.other && { ...take.other, frames: theirs };
  return { take: { ...take, frames, ...(other ? { other } : {}) }, truth };
};

/** The take with camera B seeing the person it calls 0 first, and the take's own person as 0. */
export const firstSwapped = (take: Take): Take => {
  const other = take.other;
  if (!other) {
    return take;
  }
  const frames = other.frames.map((frame) => {
    const them = frame.people?.find((person) => person.id === 0);
    const rest = (frame.people ?? []).filter((person) => person.id !== 0);
    const was = { id: 0, ...(frame.pose ? { pose: frame.pose } : {}), hands: frame.hands };
    return {
      t: frame.t,
      ...(them?.pose ? { pose: them.pose } : {}),
      hands: [],
      people: [was, ...rest],
    };
  });
  return { ...take, other: { ...other, frames } };
};
