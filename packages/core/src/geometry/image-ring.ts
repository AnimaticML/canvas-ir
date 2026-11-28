// The world-space outline of what an image op paints, shared by shapes and by snapping anchors.
import { applyToPoint } from "../math";
import type { ImageOp, Matrix2D, Point } from "../types";

/** The four corners of a box under a matrix, in drawing order. */
export const quad = (m: Matrix2D, x0: number, y0: number, x1: number, y1: number): Point[] => [
  applyToPoint(m, x0, y0),
  applyToPoint(m, x1, y0),
  applyToPoint(m, x1, y1),
  applyToPoint(m, x0, y1),
];

/** The world-space box of what an image op paints: the destination, cut down where the source leaves the image. */
export const imageRing = (op: ImageOp): Point[] | null => {
  const { source: s, dest: d, image } = op;
  const sx0 = Math.max(s.x, 0);
  const sy0 = Math.max(s.y, 0);
  const sx1 = Math.min(s.x + s.width, image.width);
  const sy1 = Math.min(s.y + s.height, image.height);
  if (sx1 <= sx0 || sy1 <= sy0) {
    return null;
  }
  const kx = d.width / s.width;
  const ky = d.height / s.height;
  return quad(
    op.transform,
    d.x + (sx0 - s.x) * kx,
    d.y + (sy0 - s.y) * ky,
    d.x + (sx1 - s.x) * kx,
    d.y + (sy1 - s.y) * ky,
  );
};
