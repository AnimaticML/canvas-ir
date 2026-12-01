// Bones at their known lengths, laid where both cameras see them. Where two rays meet is noisiest in depth, and an
// elbow or a knee put a little too near or too far bends its limb wrong. Once the person's limb lengths are known, each
// joint down a limb is put at its bone's length from the joint above it, at the point on that sphere nearest both
// cameras' rays through it: the length takes out the depth's noise, the two rays the direction's.
import { P } from "./landmarks";
import { apply, transpose } from "./linalg";
import type { Proportions } from "./skeleton";
import type { CameraPair, Match } from "./triangulate";
import { add, dot, length, normalize, scale, sub } from "./vec";
import type { Vec3 } from "./vec";

/** Each limb's joints, from the body down, and the proportion each bone's length is. */
const CHAINS: readonly (readonly [number, number, keyof Proportions])[] = [
  [P.leftShoulder, P.leftElbow, "upperArm"],
  [P.leftElbow, P.leftWrist, "forearm"],
  [P.rightShoulder, P.rightElbow, "upperArm"],
  [P.rightElbow, P.rightWrist, "forearm"],
  [P.leftHip, P.leftKnee, "thigh"],
  [P.leftKnee, P.leftAnkle, "shin"],
  [P.rightHip, P.rightKnee, "thigh"],
  [P.rightKnee, P.rightAnkle, "shin"],
];

/** A line: a point on it and its direction, of length 1. */
interface Line {
  readonly from: Vec3;
  readonly along: Vec3;
}

/** How far a point is off a line, as a vector from the line to it. */
const offLine = (line: Line, point: Vec3): Vec3 => {
  const rel = sub(point, line.from);
  return sub(rel, scale(line.along, dot(rel, line.along)));
};

/** The point at `radius` from `centre` nearest both lines, by projected descent from `start`. */
const nearestOnSphere = (
  lines: readonly Line[],
  sphere: { centre: Vec3; radius: number },
  start: Vec3,
): Vec3 => {
  let dir = normalize(sub(start, sphere.centre));
  for (let k = 0; k < 40; k++) {
    const point = add(sphere.centre, scale(dir, sphere.radius));
    // The pull toward each line, the gradient of the summed squared distances, halved.
    const pull = lines.reduce((sum, line) => add(sum, offLine(line, point)), { x: 0, y: 0, z: 0 });
    const stepped = sub(point, scale(pull, 0.45));
    dir = normalize(sub(stepped, sphere.centre));
  }
  return add(sphere.centre, scale(dir, sphere.radius));
};

/** The two rays through a joint, in A's frame. */
const raysOf = (match: Match, pair: CameraPair): Line[] => {
  const back = transpose(pair.rotation);
  return [
    { from: { x: 0, y: 0, z: 0 }, along: normalize(match.a) },
    { from: scale(apply(back, pair.translation), -1), along: normalize(apply(back, match.b)) },
  ];
};

/** A bone met this far from its known length, as a share of it, is more than noise: it is left as met. */
const TRUST = 0.25;

/** Whether a joint is met near enough its bone's length from the joint above it to be put at that length. */
const nearLength = (centre: Vec3, point: Vec3, radius: number): boolean =>
  Math.abs(length(sub(point, centre)) - radius) < TRUST * radius;

/**
 * The met points with each limb's joints put at their bones' lengths, in meters, where both cameras see them and the
 * bone was met near its length.
 */
export const atLengths = (
  points: ReadonlyMap<number, Vec3>,
  seen: { readonly matches: ReadonlyMap<number, Match>; readonly pair: CameraPair },
  proportions: Proportions,
): Map<number, Vec3> => {
  const out = new Map(points);
  for (const [from, to, part] of CHAINS) {
    const centre = out.get(from);
    const point = out.get(to);
    const match = seen.matches.get(to);
    const radius = proportions[part];
    if (centre && point && match && nearLength(centre, point, radius)) {
      out.set(to, nearestOnSphere(raysOf(match, seen.pair), { centre, radius }, point));
    }
  }
  return out;
};
