import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { FaceShape, FaceState } from "@canvas-ir/motion";

/** Optional authored controls on the glTF jaw node. Slide vectors are in the jaw parent's space, in metres. */
export interface FaceControls {
  readonly jawSlide: { readonly left: Vector3; readonly forward: Vector3 } | null;
  readonly mouthCloseWithJawOpen: boolean;
  readonly tongueFullAt: number;
}

type Weights = FaceState["weights"];

const finite = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const vector = (value: unknown): Vector3 | undefined => {
  if (!Array.isArray(value) || value.length !== 3) {
    return undefined;
  }
  const coordinates: readonly unknown[] = value;
  const [x, y, z] = coordinates;
  return finite(x) && finite(y) && finite(z) ? new Vector3(x, y, z) : undefined;
};

function readControls(jaw: TransformNode | undefined): Record<string, unknown> {
  const metadata = jaw?.metadata as { gltf?: { extras?: { faceControls?: unknown } } } | undefined;
  const data = metadata?.gltf?.extras?.faceControls;
  return data && typeof data === "object" ? (data as Record<string, unknown>) : {};
}

export function faceControls(jaw: TransformNode | undefined): FaceControls {
  const authored = readControls(jaw);
  const left = vector(authored.slideLeft);
  const forward = vector(authored.slideForward);
  const threshold = authored.tongueFullAt;
  return {
    jawSlide:
      left || forward ? { left: left ?? Vector3.Zero(), forward: forward ?? Vector3.Zero() } : null,
    mouthCloseWithJawOpen: authored.mouthCloseWithJawOpen === true,
    tongueFullAt: finite(threshold) && threshold > 0 && threshold <= 1 ? threshold : 0,
  };
}

export const faceWeight = (weights: Weights | undefined, shape: FaceShape): number =>
  weights?.[shape] ?? 0;

/** Without authored metadata, ARKit channels are applied directly. */
export function expressionWeight(
  shape: FaceShape,
  weights: Weights | undefined,
  controls: FaceControls,
): number {
  const weight = faceWeight(weights, shape);
  const open = faceWeight(weights, "jawOpen");
  if (shape === "mouthClose" && controls.mouthCloseWithJawOpen) {
    return weight * open;
  }
  if (shape === "tongueOut" && controls.tongueFullAt > 0) {
    return weight * Math.min(open / controls.tongueFullAt, 1);
  }
  return weight;
}

export function slide(
  jawSlide: NonNullable<FaceControls["jawSlide"]>,
  weights: Weights | undefined,
): Vector3 {
  const sideways = faceWeight(weights, "jawLeft") - faceWeight(weights, "jawRight");
  return jawSlide.left
    .scale(sideways)
    .addInPlace(jawSlide.forward.scale(faceWeight(weights, "jawForward")));
}
