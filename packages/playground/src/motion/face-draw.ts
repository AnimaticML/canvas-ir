// The face over the camera's image: the eyes' and mouth's outlines through the points a frame keeps of it.
import type { RecordingContext } from "canvas-ir";
import { facePoint } from "@canvas-ir/motion";
import type { FaceObservation, FacePoint, Landmark } from "@canvas-ir/motion";

const OUTLINES: readonly (readonly FacePoint[])[] = [
  ["rightEyeOuter", "rightEyeTop", "rightEyeInner", "rightEyeBottom", "rightEyeOuter"],
  ["leftEyeOuter", "leftEyeTop", "leftEyeInner", "leftEyeBottom", "leftEyeOuter"],
  ["mouthRight", "upperLip", "mouthLeft", "lowerLip", "mouthRight"],
];

/** A line through the points, in order. */
const strokeThrough = (
  ctx: RecordingContext,
  points: readonly { x: number; y: number }[],
): void => {
  const [start, ...rest] = points;
  if (!start) {
    return;
  }
  ctx.beginPath();
  ctx.moveTo(start.x, start.y);
  for (const point of rest) {
    ctx.lineTo(point.x, point.y);
  }
  ctx.stroke();
};

/** Outlines the face's eyes and mouth, when there is a face, placing points on the canvas with `place`. */
export const strokeFace = (
  ctx: RecordingContext,
  face: FaceObservation | undefined,
  place: (point: Landmark) => { x: number; y: number },
): void => {
  if (!face) {
    return;
  }
  ctx.strokeStyle = "rgba(250, 204, 21, 0.95)";
  ctx.lineWidth = 1.5;
  for (const outline of OUTLINES) {
    const points = outline.flatMap((name) => {
      const point = facePoint(face, name);
      return point ? [place(point)] : [];
    });
    strokeThrough(ctx, points);
  }
};
