// How far apart two cameras' clocks are for what they see. Each camera stamps a frame when its tracker is done with
// it, and phones take different times to capture and track a frame, often 50 to 150 ms; so the other camera's view
// stamped at the same moment is of a slightly different moment, and a quick movement seen by both doesn't meet. The
// offset is where the two cameras' rays through the body meet best, once they are calibrated (epipolar.ts).
import { residuals } from "./epipolar";
import { solve } from "./linalg";
import type { Frame } from "./take";
import type { Pinhole } from "./triangulate";
import { matchesOf } from "./two-view-match";
import type { CameraRig } from "./two-view-match";
import type { ViewTrack } from "./view-track";
import { median } from "./vec";

/** The offsets looked at, in ms either way, and how finely. */
const RANGE = 200;

const STEP = 10;

/** At most this many frames are looked at, spread over the take. */
const SAMPLES = 150;

/** The frames of camera A to match, with A's pinhole, and camera B's views over time. */
export interface OffsetSearch {
  readonly frames: readonly Frame[];
  readonly pinhole: Pinhole;
  readonly track: ViewTrack;
}

/** How far the cameras' rays miss, the median over the frames, with B's views taken `offset` ms later. */
export const missAt = (rig: CameraRig, search: OffsetSearch, offset: number): number => {
  const step = Math.max(1, Math.floor(search.frames.length / SAMPLES));
  const misses = search.frames.flatMap((frame, index) => {
    const other = index % step === 0 && frame.pose ? search.track.at(frame.t + offset) : null;
    if (!other || !frame.pose) {
      return [];
    }
    const own = { ...frame.pose, pinhole: search.pinhole };
    return residuals(rig.pair, [...matchesOf(own, other, rig.focal).values()]).map(Math.abs);
  });
  return misses.length >= 50 ? median(misses) : Infinity;
};

/** The rays must meet clearly better at an offset than at none, by this share of the misses, for it to be taken. */
const CLEAR = 0.85;

/** Around the best offset, how far either way the misses are fitted with a parabola, in ms. */
const AROUND = 70;

/** The sum over the rows of a value times x to the power. */
const momentOf = (
  rows: readonly { x: number; miss: number }[],
  power: number,
  withMiss: boolean,
): number => rows.reduce((sum, row) => sum + (withMiss ? row.miss : 1) * row.x ** power, 0);

/**
 * The lowest point of the parabola through these misses, by least squares. A view blended between two of B's frames is
 * less noisy than one of them alone, so the misses dip a little between B's frames; the parabola looks past that.
 */
const vertexOf = (points: readonly { offset: number; miss: number }[], centre: number): number => {
  // In offsets from the centre, scaled to about 1, for a well-conditioned fit of miss = a x² + b x + c.
  const rows = points.map(({ offset, miss }) => ({ x: (offset - centre) / AROUND, miss }));
  const sums = [4, 3, 2, 1, 0].map((power) => momentOf(rows, power, false));
  const normal = [0, 1, 2].map((row) => sums.slice(row, row + 3));
  const [curve = 0, slope = 0] = solve(
    normal,
    [2, 1, 0].map((power) => momentOf(rows, power, true)),
  );
  if (!(curve > 0)) {
    return centre;
  }
  return centre + Math.max(-1, Math.min(1, -slope / (2 * curve))) * AROUND;
};

/** The offset, in ms, at which the rays meet best: what to add to a time of A's for the same moment in B's views. */
export const offsetOf = (rig: CameraRig, search: OffsetSearch): number => {
  const tried: { offset: number; miss: number }[] = [];
  for (let offset = -RANGE; offset <= RANGE; offset += STEP) {
    tried.push({ offset, miss: missAt(rig, search, offset) });
  }
  const best = tried.reduce((low, each) => (each.miss < low.miss ? each : low));
  if (!Number.isFinite(best.miss)) {
    return 0;
  }
  // Where the misses hardly change with the offset, as when the movement is slow, it can't be told: none is taken.
  const atZero = tried.find((each) => each.offset === 0)?.miss ?? Infinity;
  if (best.miss > CLEAR * atZero) {
    return 0;
  }
  const near = tried.filter(
    (each) => Math.abs(each.offset - best.offset) <= AROUND && Number.isFinite(each.miss),
  );
  return Math.round(vertexOf(near, best.offset));
};
