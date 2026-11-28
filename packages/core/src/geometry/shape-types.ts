// What a shape is: an op's painted area, outline and clips in world space, as hit tests and snapping read it.
import type { FillRule, Op, Point } from "../types";
import type { Box } from "./bounds";
import type { Polyline } from "./flatten";
import type { ConvexPolygon } from "./stroke";

/**
 * Everything the queries need about one op, derived once and cached: world-space
 * outlines for its painted area, exact geometry bounds and paint bounds.
 */
export interface Shape {
  readonly op: Op;
  /** Bounds of the path itself, with curve extrema exact. Empty for an op that paints nothing. */
  readonly geometryBox: Box;
  /** Bounds of everything the op paints or clears. */
  readonly paintBox: Box;
  /** Fill and clear: the closed rings of the painted area, in world space. */
  readonly rings: readonly (readonly Point[])[];
  /** Stroke: convex pieces whose union is the stroked area, with their boxes. */
  readonly pieces: readonly ConvexPolygon[];
  readonly pieceBoxes: readonly Box[];
  /** The path's centerline in world space, for closest-point queries. */
  readonly centerline: readonly Polyline[];
  /** The clip region: a point must be inside every one of these. */
  readonly clips: readonly ClipShape[];
  /** An image with an outline: `rings` are its silhouette, filled nonzero, instead of its box. */
  readonly silhouette?: boolean;
}

export interface ClipShape {
  readonly rings: readonly (readonly Point[])[];
  readonly fillRule: FillRule;
  readonly box: Box;
}
