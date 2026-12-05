// What two cameras both see of a moment, and how sure of it they are: the views, the calibrated pair they come from, and
// each point both are sure of as its two rays. Calibrating (rig-calibrator.ts), triangulating (two-view.ts) and the
// hands (two-view-hands.ts) all start from these.
import type { Landmark } from "./landmarks";
import type { Proportions } from "./skeleton";
import type { HandObservation } from "./take";
import { rayOf } from "./triangulate";
import type { CameraPair, Match, Pinhole } from "./triangulate";

/** One camera's view of a moment: its body landmarks, in the image and as its tracker places them, and its pinhole. */
export interface View {
  readonly image: readonly Landmark[];
  readonly world: readonly Landmark[];
  readonly pinhole: Pinhole;
  readonly hands?: readonly HandObservation[];
}

/** What goes with camera A's frame: A's own pinhole, and camera B's view of the same moment. */
export interface Pairing {
  readonly pinhole: Pinhole;
  readonly other: View;
}

/** A calibrated pair of cameras: how B stands from A, in meters, and how their pinholes were corrected. */
export interface CameraRig {
  readonly pair: CameraPair;
  /** How far apart the cameras are, in meters. */
  readonly baseline: number;
  /** The share of kept matches that fit the calibration. */
  readonly inliers: number;
  /** Each camera's focal length as found, over the one its pinhole was given with: above 1, a narrower view. */
  readonly focal: { readonly a: number; readonly b: number };
  /** How much the limbs stretch and shrink as seen with it, over their lengths: 0.03 is 3%, steady. */
  readonly stretch: number;
  /** Whether the other camera's tracker names the person's left and right the other way round, as from behind. */
  readonly swapped?: boolean;
  /** The person's limb lengths, in meters, once known: each joint down a limb is then put at them (two-view-lengths.ts). */
  readonly lengths?: Proportions;
}

/** How sure the tracker must be of a point, in both views, to use it. */
const SURE = 0.7;

/** A pinhole with its focal length scaled. */
export const refocused = (pinhole: Pinhole, scale: number): Pinhole => ({
  ...pinhole,
  focalX: pinhole.focalX * scale,
});

/** The points both views are sure of, each as its two rays; with each camera's focal length scaled, when given. */
export const matchesOf = (
  viewA: View,
  viewB: View,
  focal: CameraRig["focal"] = { a: 1, b: 1 },
): Map<number, Match> => {
  const [pinA, pinB] = [refocused(viewA.pinhole, focal.a), refocused(viewB.pinhole, focal.b)];
  const out = new Map<number, Match>();
  viewA.image.forEach((point, index) => {
    const other = viewB.image[index];
    if (other && (point.visibility ?? 1) >= SURE && (other.visibility ?? 1) >= SURE) {
      out.set(index, { a: rayOf(point, pinA), b: rayOf(other, pinB) });
    }
  });
  return out;
};
