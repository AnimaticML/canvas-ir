// Depth from two cameras. Each sees the same body points at the same moment; through a pinhole of known field of
// view each point is a ray from its camera, and once it is known how the cameras stand (epipolar.ts), each point is
// where its two rays pass closest, in camera A's frame: real depth instead of one camera's guess.
import { apply, transpose } from "./linalg";
import type { Matrix } from "./linalg";
import type { Landmark } from "./landmarks";
import { add, dot, length, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** How B's frame sits in A's: a point x in A's camera frame is R x + t in B's. */
export interface CameraPair {
  readonly rotation: Matrix;
  readonly translation: Vec3;
}

export interface Match {
  /** The ray through the point from camera A, as (x, y, 1) in its frame (x right, y down, z ahead). */
  readonly a: Vec3;
  readonly b: Vec3;
}

/** A pinhole: its focal length in widths of the image, and its height over its width (see projection). */
export interface Pinhole {
  readonly focalX: number;
  readonly aspect: number;
}

/** The ray through an image point (0 to 1 across and down). */
export const rayOf = (point: Landmark, pinhole: Pinhole): Vec3 =>
  v((point.x - 0.5) / pinhole.focalX, ((point.y - 0.5) * pinhole.aspect) / pinhole.focalX, 1);

export interface Meeting {
  /** Halfway between the rays where they pass closest, in A's frame. */
  readonly point: Vec3;
  /** How far along each ray that is, in its camera's z. */
  readonly depthA: number;
  readonly depthB: number;
  /** How far apart the rays pass. */
  readonly gap: number;
}

/** Where two rays pass closest; null for parallel rays. */
export const closest = (match: Match, pair: CameraPair): Meeting | null => {
  const back = transpose(pair.rotation);
  const centre = scale(apply(back, pair.translation), -1);
  const toB = apply(back, match.b);
  const across = sub(v(0, 0, 0), centre);
  const lengthA = dot(match.a, match.a);
  const between = dot(match.a, toB);
  const lengthB = dot(toB, toB);
  const denominator = lengthA * lengthB - between * between;
  if (Math.abs(denominator) < 1e-12) {
    return null;
  }
  const along = (between * dot(toB, across) - lengthB * dot(match.a, across)) / denominator;
  const alongB = (lengthA * dot(toB, across) - between * dot(match.a, across)) / denominator;
  const onA = scale(match.a, along);
  const onB = add(centre, scale(toB, alongB));
  return {
    point: scale(add(onA, onB), 0.5),
    depthA: along,
    depthB: alongB,
    gap: length(sub(onA, onB)),
  };
};

/** The pair with its baseline `meters` long. */
export const scaled = (pair: CameraPair, meters: number): CameraPair => ({
  rotation: pair.rotation,
  translation: scale(pair.translation, meters / (length(pair.translation) || 1)),
});

/** A point whose two rays miss each other by more than this share of its distance is not trusted. */
const MISS = 0.04;

/** Each match's point where its rays meet with the pair, when they come close enough and lie ahead of both cameras. */
export const meet = (matches: ReadonlyMap<number, Match>, pair: CameraPair): Map<number, Vec3> => {
  const out = new Map<number, Vec3>();
  for (const [index, match] of matches) {
    const hit = closest(match, pair);
    if (hit && hit.depthA > 0 && hit.depthB > 0 && hit.gap < MISS * length(hit.point)) {
      out.set(index, hit.point);
    }
  }
  return out;
};
