// Boxes in the plane.
import type { Rect } from "canvas-ir";

/** The smallest box around all the boxes given, or null when there are none. */
export const union = (boxes: readonly (Rect | null)[]): Rect | null => {
  const there = boxes.filter((box): box is Rect => box !== null);
  if (there.length === 0) {
    return null;
  }
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const box of there) {
    minX = Math.min(minX, box.x);
    minY = Math.min(minY, box.y);
    maxX = Math.max(maxX, box.x + box.width);
    maxY = Math.max(maxY, box.y + box.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
};
