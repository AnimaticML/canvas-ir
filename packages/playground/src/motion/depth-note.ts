// The Details panel's note on depth from more than one camera: for each part of the body, how much of it the cameras
// met together (metShare and metCoverage in packages/motion), live for the frame and replayed over the take.
import type { DepthPart } from "@canvas-ir/motion";

const NAMES: Record<DepthPart, string> = { head: "head", arms: "arms", legs: "legs", feet: "feet" };

/** The note, with how steady the limbs stayed as calibrated, when known. */
export const depthNote = (shares: Record<DepthPart, number>, stretch: number | null): string => {
  const parts = (Object.keys(NAMES) as DepthPart[])
    .map((part) => `${NAMES[part]} ${(shares[part] * 100).toFixed(0)}%`)
    .join(", ");
  const steady =
    stretch === null ? "" : ` Limbs steady to ${(stretch * 100).toFixed(0)}% as calibrated.`;
  return `<h2>Depth from more than one camera</h2><p>${parts}; the rest is one camera's guess.${steady}</p>`;
};
