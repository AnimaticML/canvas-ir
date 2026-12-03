import { FACE_SHAPES } from "@canvas-ir/motion";
import type { FaceShape, FaceState } from "@canvas-ir/motion";

export const checkShapes = ["jawOpen", "eyeBlinkLeft", "eyeBlinkRight"] as const;

export type FaceSample = "neutral" | (typeof checkShapes)[number];

export function syntheticFace(sample: FaceSample): FaceState {
  const weights = Object.fromEntries(
    FACE_SHAPES.map((shape) => [shape, Number(shape === sample)]),
  ) as Record<FaceShape, number>;
  return { weights, head: null };
}
