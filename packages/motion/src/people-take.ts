// One person out of a take of several. A take is of the first person in view (people.ts); everyone else is kept in
// each frame by their id in that camera, and so are the people each other camera in the room saw. Picking one person
// gives a take of them alone, each other camera's frames reduced to whoever that person is there (two-view-people.ts).
import type { Frame, Take, TakeOther } from "./take";

/** Who in one camera's frames: the person the take is of, or someone else by their id there. */
export type Who = "main" | number;

/** Every other camera of the take, each with its name in the room, or "camera 2", "camera 3"… when it has none. */
export const namedCameras = (take: Take): (TakeOther & { readonly peer: string })[] =>
  [...(take.other ? [take.other] : []), ...(take.others ?? [])].map((other, i) => ({
    ...other,
    peer: other.peer ?? `camera ${String(i + 2)}`,
  }));

/** Everyone else the take's own camera saw, by id, in the order first seen. */
export const peopleOf = (take: Take): number[] =>
  [
    ...new Set(take.frames.flatMap((frame) => (frame.people ?? []).map((person) => person.id))),
  ].sort((first, second) => first - second);

/** One person's frames, as if they were the only one seen; empty of them where they weren't. */
export const framesOf = (frames: readonly Frame[], who: Who): Frame[] =>
  frames.map((frame) => {
    const seen = who === "main" ? frame : frame.people?.find((person) => person.id === who);
    return { t: frame.t, ...(seen?.pose ? { pose: seen.pose } : {}), hands: seen?.hands ?? [] };
  });

/**
 * A take of one person alone: their frames in this camera, and in each other camera whoever they are there, by the
 * camera's name in `there`. The take's own person is the same in every camera unless `there` says otherwise; anyone
 * else is seen only by the cameras `there` names.
 */
export const personTake = (
  take: Take,
  who: Who,
  there: ReadonlyMap<string, Who> = new Map(),
): Take => {
  const cameras = namedCameras(take).flatMap((other) => {
    const them = there.get(other.peer) ?? (who === "main" ? "main" : null);
    return them === null ? [] : [{ ...other, frames: framesOf(other.frames, them) }];
  });
  const [other, ...others] = cameras;
  const rest = Object.fromEntries(
    Object.entries(take).filter(([key]) => key !== "other" && key !== "others"),
  ) as Omit<Take, "other" | "others">;
  return {
    ...rest,
    frames: framesOf(take.frames, who),
    ...(other ? { other } : {}),
    ...(others.length ? { others } : {}),
  };
};
