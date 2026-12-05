// Left and right as each camera's tracker names them. A tracker takes the person to face it, so a camera that sees
// them from behind, or turned more than side-on, often calls their left their right; paired point by point with the
// other camera, every left point then meets a right one, and the body bends wrong. Once the cameras are calibrated,
// each of the other camera's views is tried as named and with its sides swapped, and the one whose rays meet best is
// kept; while calibrating, the same is done for the whole set of moments.
import { residuals } from "./epipolar";
import { POSE } from "./landmarks";
import type { CameraPair } from "./triangulate";
import { matchesOf } from "./two-view-match";
import type { CameraRig, View } from "./two-view-match";
import { median } from "./vec";

/** A landmark's name on the other side of the body. */
const otherName = (name: string): string => {
  if (name.startsWith("left")) {
    return `right${name.slice(4)}`;
  }
  return name.startsWith("right") ? `left${name.slice(5)}` : name;
};

/** Each body landmark's index on the other side: the left shoulder's is the right shoulder's, the nose its own. */
const OTHER_SIDE: readonly number[] = POSE.map((name, index) => {
  const found = (POSE as readonly string[]).indexOf(otherName(name));
  return found === -1 ? index : found;
});

const otherHand = (side: "left" | "right" | null): "left" | "right" | null => {
  if (side === null) {
    return null;
  }
  return side === "left" ? "right" : "left";
};

/** A view with its left and right swapped, hands too. */
export const swappedSides = (view: View): View => ({
  ...view,
  image: view.image.map((point, index) => view.image[OTHER_SIDE[index] ?? index] ?? point),
  world: view.world.map((point, index) => view.world[OTHER_SIDE[index] ?? index] ?? point),
  hands: (view.hands ?? []).map((hand) => ({ ...hand, side: otherHand(hand.side) })),
});

/** How far the two views' rays miss with the pair: the median over the points both are sure of. */
export const missOf = (
  own: View,
  other: View,
  rig: { pair: CameraPair; focal: CameraRig["focal"] },
): number => {
  const matches = [...matchesOf(own, other, rig.focal).values()];
  return matches.length >= 6 ? median(residuals(rig.pair, matches).map(Math.abs)) : Infinity;
};

/**
 * How much better the other way round must meet for one moment to be read against the camera's usual way. Seen 70°
 * apart, a seated person's left and right points both lie near the other camera's lines through them, so moment by
 * moment either way can meet a little better (as much as a third); a camera seeing from behind meets clearly better.
 */
const CLEARLY = 0.5;

/**
 * The other camera's view as its tracker names it, or with its sides swapped: the way this camera's rays meet it best
 * over the take (`swapped` on the rig, from calibrating), unless this moment's rays clearly meet the other way better.
 */
export const bestSides = (
  own: View,
  other: View,
  rig: { pair: CameraPair; focal: CameraRig["focal"]; swapped?: boolean | undefined },
): View => {
  const swapped = swappedSides(other);
  const [usual, unusual] = rig.swapped ? [swapped, other] : [other, swapped];
  return missOf(own, unusual, rig) < CLEARLY * missOf(own, usual, rig) ? unusual : usual;
};
