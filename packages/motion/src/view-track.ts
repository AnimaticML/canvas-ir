// Another camera's views over time, and its view at any moment: blended between the two views either side when they
// are close together, or the nearest when one is close enough. Two cameras' frames never fall at the same moment.
import type { Landmark } from "./landmarks";
import type { View } from "./two-view-match";

/** Views either side further apart than this, in ms, aren't blended; and the nearest must be within PAIR_WITHIN. */
const BLEND_ACROSS = 250;

const PAIR_WITHIN = 40;

/** A view ahead of the latest is carried on from the views this far back, in ms, so one view's noise isn't magnified. */
const TREND_OVER = 100;

const mix = (from: readonly Landmark[], to: readonly Landmark[], share: number): Landmark[] =>
  from.map((point, index) => {
    const other = to[index] ?? point;
    const lerp = (key: "x" | "y" | "z") => point[key] + (other[key] - point[key]) * share;
    const sure = Math.min(point.visibility ?? 1, other.visibility ?? 1);
    return { x: lerp("x"), y: lerp("y"), z: lerp("z"), visibility: sure };
  });

/** A view between two, `share` of the way from the first to the second; its hands are the nearer one's. */
const blend = (from: View, to: View, share: number): View => ({
  pinhole: to.pinhole,
  image: mix(from.image, to.image, share),
  world: mix(from.world, to.world, share),
  hands: (share < 0.5 ? from : to).hands ?? [],
});

export class ViewTrack {
  private readonly views: { t: number; view: View }[] = [];

  /** Keeps views for at most `keep` ms back from the latest; all of them by default. */
  constructor(private readonly keep = Infinity) {}

  /** Adds a view, at a time after the others. */
  add(t: number, view: View): void {
    this.views.push({ t, view });
    while ((this.views[0]?.t ?? t) < t - this.keep) {
      this.views.shift();
    }
  }

  clear(): void {
    this.views.length = 0;
  }

  get size(): number {
    return this.views.length;
  }

  /** The time of the latest view, or -Infinity before any. */
  get latest(): number {
    return this.views.at(-1)?.t ?? -Infinity;
  }

  /** The view at `t`: blended from the views either side, or the nearest when one is close enough; else null. */
  at(t: number): View | null {
    const after = this.firstFrom(t);
    const next = this.views[after];
    const before = this.views[(after === -1 ? this.views.length : after) - 1];
    if (before && next && before.t < t && next.t - before.t <= BLEND_ACROSS) {
      return blend(before.view, next.view, (t - before.t) / (next.t - before.t));
    }
    const near = [before, next].find((each) => each && Math.abs(each.t - t) <= PAIR_WITHIN);
    return near?.view ?? null;
  }

  /**
   * The view at `t`, as `at` gives it; past the latest view by at most `ahead` ms, the latest carried on the way it was
   * going over the last 100 ms, for a view that hasn't arrived yet. Null further ahead.
   */
  ahead(t: number, ahead: number): View | null {
    const last = this.views.at(-1);
    if (!last || t <= last.t) {
      return this.at(t);
    }
    if (t - last.t > ahead) {
      return null;
    }
    const from = this.views[Math.max(0, this.firstFrom(last.t - TREND_OVER))];
    if (!from || from.t >= last.t) {
      return last.view;
    }
    return blend(from.view, last.view, (t - from.t) / (last.t - from.t));
  }

  /** The index of the first view at or after `t` (a binary search), or -1 when there is none. */
  private firstFrom(t: number): number {
    let low = 0;
    let high = this.views.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if ((this.views[middle]?.t ?? Infinity) < t) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low < this.views.length ? low : -1;
  }
}
