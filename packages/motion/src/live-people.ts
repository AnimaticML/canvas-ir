// Who is who between two cameras live, frame by frame, once they are calibrated: as for a take (two-view-people.ts),
// someone seen by both is the pair of people whose rays through the middle of the body pass nearest, now on average
// over the last moments both were seen, so that a match settles in a few frames and follows people swapping places.
import { middleOf, pickPairs, raysGap } from "./two-view-people";
import type { CameraRig, View } from "./two-view-match";

/** How much each new moment counts in a pair's running gap. */
const NEW = 0.2;

/** How many moments a pair must be seen in before it can be matched. */
const LEAST = 5;

/** A pair not seen for this many moments is forgotten. */
const FORGET = 30;

interface Gap {
  gap: number;
  seen: number;
  last: number;
}

export class LivePeople {
  private readonly gaps = new Map<string, Gap>();

  private moment = 0;

  /**
   * Takes the people this camera sees and the other camera's at the same moment, by their ids in each, and gives
   * whoever each of this camera's people is in the other.
   */
  match(
    own: ReadonlyMap<number, View>,
    theirs: ReadonlyMap<number, View>,
    rig: CameraRig,
  ): Map<number, number> {
    this.moment += 1;
    for (const [id, here] of own) {
      for (const [them, there] of theirs) {
        this.note(`${String(id)}:${String(them)}`, gapOf(here, there, rig));
      }
    }
    this.forget();
    const pairs = [...own.keys()].flatMap((id) =>
      [...theirs.keys()].flatMap((them) => {
        const kept = this.gaps.get(`${String(id)}:${String(them)}`);
        return kept && kept.seen >= LEAST ? [{ id, them, gap: kept.gap }] : [];
      }),
    );
    return pickPairs(pairs);
  }

  private note(key: string, gap: number | null): void {
    if (gap === null) {
      return;
    }
    const kept = this.gaps.get(key);
    const mean = kept ? kept.gap + (gap - kept.gap) * NEW : gap;
    this.gaps.set(key, { gap: mean, seen: (kept?.seen ?? 0) + 1, last: this.moment });
  }

  private forget(): void {
    for (const [key, kept] of this.gaps) {
      if (this.moment - kept.last > FORGET) {
        this.gaps.delete(key);
      }
    }
  }

  clear(): void {
    this.gaps.clear();
  }
}

/** How far apart the rays through the middles of two people's bodies pass, in meters; null when either isn't sure. */
const gapOf = (here: View, there: View, rig: CameraRig): number | null => {
  const [own, other] = [middleOf(here), middleOf(there)];
  return own && other
    ? raysGap(
        { middle: own, pinhole: here.pinhole },
        { middle: other, pinhole: there.pinhole },
        rig,
      )
    : null;
};
