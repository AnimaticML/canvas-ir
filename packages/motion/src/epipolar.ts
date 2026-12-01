// How two cameras stand, fitted from rays both cast at the same body points. The tracker's own world landmarks, one
// set from each camera, already say roughly how B is turned from A (their depth is a guess, so the turn comes out a
// little short); with that turn, which way B stands follows from the rays alone, and then both are refined together
// so that every pair of rays meets as nearly as it can (least squares on Sampson's distance, with a robust loss so
// that a mistracked point doesn't pull the fit).
import { apply, multiply, nullVector, solve, svd3, transpose } from "./linalg";
import type { Matrix } from "./linalg";
import { closest } from "./triangulate";
import type { CameraPair, Match } from "./triangulate";
import { cross, dot, length, normalize, scale, v } from "./vec";
import type { Vec3 } from "./vec";

/** The turn that best takes points as A's tracker places them onto the same points as B's does (Kabsch's method). */
export const turnBetween = (pairs: readonly Match[]): Matrix => {
  const sums = [0, 1, 2].map(() => [0, 0, 0]);
  for (const pair of pairs) {
    const from = [pair.a.x, pair.a.y, pair.a.z];
    const to = [pair.b.x, pair.b.y, pair.b.z];
    sums.forEach((row, i) => {
      row.forEach((value, k) => {
        row[k] = value + (from[i] ?? 0) * (to[k] ?? 0);
      });
    });
  }
  const { left, right } = svd3(sums);
  return multiply(right, transpose(left));
};

const skew = (vec: Vec3): Matrix => [
  [0, -vec.z, vec.y],
  [vec.z, 0, -vec.x],
  [-vec.y, vec.x, 0],
];

/** The turn by a rotation vector (Rodrigues' formula). */
const turnBy = (spin: Vec3): Matrix => {
  const angle = length(spin);
  if (angle < 1e-12) {
    return skew(v(0, 0, 0)).map((row, i) => row.map((_value, k) => (i === k ? 1 : 0)));
  }
  const axis = skew(scale(spin, 1 / angle));
  const twice = multiply(axis, axis);
  return axis.map((row, i) =>
    row.map(
      (value, k) =>
        (i === k ? 1 : 0) + Math.sin(angle) * value + (1 - Math.cos(angle)) * (twice[i]?.[k] ?? 0),
    ),
  );
};

/** For a known turn, which way B stands from A: each match says t · (R a × b) = 0. */
const directionFor = (rotation: Matrix, matches: readonly Match[]): Vec3 => {
  const rows = matches.map((match) => {
    const normal = cross(apply(rotation, match.a), match.b);
    return [normal.x, normal.y, normal.z];
  });
  const [x = 0, y = 0, z = 1] = nullVector(rows);
  return v(x, y, z);
};

/** How far each match is from fitting the pair, signed, in normalized image units (Sampson's distance). */
export const residuals = (pair: CameraPair, matches: readonly Match[]): number[] => {
  const essential = multiply(skew(pair.translation), pair.rotation);
  const back = transpose(essential);
  return matches.map((match) => {
    const lineInB = apply(essential, match.a);
    const lineInA = apply(back, match.b);
    const spread = lineInB.x ** 2 + lineInB.y ** 2 + lineInA.x ** 2 + lineInA.y ** 2;
    return dot(match.b, lineInB) / Math.sqrt(spread + 1e-18);
  });
};

/** The pair moved by six small amounts: a rotation vector applied to B's turn, and a shift of its direction. */
const moved = (pair: CameraPair, amounts: readonly number[]): CameraPair => ({
  rotation: multiply(turnBy(v(amounts[0] ?? 0, amounts[1] ?? 0, amounts[2] ?? 0)), pair.rotation),
  translation: normalize(
    v(
      pair.translation.x + (amounts[3] ?? 0),
      pair.translation.y + (amounts[4] ?? 0),
      pair.translation.z + (amounts[5] ?? 0),
    ),
  ),
});

const robustCost = (errors: readonly number[], spread: number): number =>
  errors.reduce((sum, error) => sum + Math.log(1 + (error * error) / spread), 0);

const NUDGE = 1e-6;

const SIX = [0, 1, 2, 3, 4, 5];

/** The damped normal equations of one Gauss–Newton step, each match weighted by the robust loss. */
const normalEquations = (pair: CameraPair, matches: readonly Match[], spread: number) => {
  const base = residuals(pair, matches);
  const weights = base.map((error) => 1 / (1 + (error * error) / spread));
  const slopes = SIX.map((k) =>
    residuals(
      moved(
        pair,
        SIX.map((i) => (i === k ? NUDGE : 0)),
      ),
      matches,
    ).map((error, n) => (error - (base[n] ?? 0)) / NUDGE),
  );
  const weighted = (one: readonly number[], other: readonly number[]) =>
    one.reduce((sum, value, n) => sum + (weights[n] ?? 0) * value * (other[n] ?? 0), 0);
  return {
    lhs: slopes.map((row) => slopes.map((col) => weighted(row, col))),
    rhs: slopes.map((row) => -weighted(row, base)),
    cost: robustCost(base, spread),
  };
};

/** Levenberg–Marquardt from a first guess. */
const refine = (start: CameraPair, matches: readonly Match[], spread: number): CameraPair => {
  let pair = start;
  let damping = 1e-3;
  for (let round = 0; round < 40 && damping < 1e6; round++) {
    const { lhs, rhs, cost } = normalEquations(pair, matches, spread);
    const damped = lhs.map((row, i) =>
      row.map((value, k) => (i === k ? value * (1 + damping) + 1e-12 : value)),
    );
    const next = moved(pair, solve(damped, rhs));
    const better = robustCost(residuals(next, matches), spread) < cost;
    pair = better ? next : pair;
    damping = better ? damping / 3 : damping * 10;
  }
  return pair;
};

const ahead = (pair: CameraPair, matches: readonly Match[]): number =>
  matches.filter((match) => {
    const hit = closest(match, pair);
    return hit !== null && hit.depthA > 0 && hit.depthB > 0;
  }).length;

export interface Calibration {
  /** With the baseline one unit long. */
  readonly pair: CameraPair;
  /** The share of matches that fit. */
  readonly inliers: number;
  readonly matches: number;
}

/** At most this many matches are fitted, spread over all of them, to keep it quick. */
const POOL = 1500;

/**
 * Calibrates two cameras from matched rays, starting from a rough turn (turnBetween), or from a pair as it was put by
 * hand. `tolerance` is how far, in squared normalized image units, a match may be from the fit and still count as
 * fitting it.
 */
export const calibrate = (
  matches: readonly Match[],
  rough: Matrix | CameraPair,
  tolerance = 1.5e-4,
): Calibration | null => {
  if (matches.length < 16) {
    return null;
  }
  const step = Math.max(1, Math.floor(matches.length / POOL));
  const pool = matches.filter((_match, i) => i % step === 0);
  const start =
    "rotation" in rough
      ? { rotation: rough.rotation, translation: normalize(rough.translation) }
      : { rotation: rough, translation: directionFor(rough, pool) };
  const fitted = refine(start, pool, tolerance);
  const flipped = { rotation: fitted.rotation, translation: scale(fitted.translation, -1) };
  const pair = ahead(flipped, pool) > ahead(fitted, pool) ? flipped : fitted;
  const fitting = residuals(pair, matches).filter((error) => error * error < tolerance).length;
  return { pair, inliers: fitting / matches.length, matches: matches.length };
};
