// The objects found, boxed and named over the camera's image.
import type { RecordingContext } from "canvas-ir";
import type { SeenObject } from "@canvas-ir/motion";

/** Boxes each object and names it, placing the image's points on the canvas with `place`. */
export const strokeObjects = (
  ctx: RecordingContext,
  objects: readonly SeenObject[] | undefined,
  place: (point: { x: number; y: number }) => { x: number; y: number },
): void => {
  ctx.strokeStyle = "rgba(251, 146, 60, 0.95)";
  ctx.fillStyle = "rgba(251, 146, 60, 0.95)";
  ctx.lineWidth = 2;
  for (const object of objects ?? []) {
    const from = place(object.box);
    const to = place({ x: object.box.x + object.box.width, y: object.box.y + object.box.height });
    ctx.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
  }
};

/** Each object's name and how sure the detector was, for writing beside its box. */
export const objectLabel = (object: SeenObject): string =>
  `${object.name} ${String(Math.round(object.score * 100))}%`;
