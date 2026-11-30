// The hands from two cameras. The hand tracker's own shape of a hand is good (its fingers' bends and lengths); what
// one camera can't tell is how the hand is turned in depth. So where both cameras see a hand, its points are met
// from both views (triangulate.ts) and the tracker's shape is turned, as one piece, to lie over them best.
import { turnBetween } from "./epipolar";
import { apply } from "./linalg";
import type { Landmark } from "./landmarks";
import { matchHands } from "./solve-hands";
import type { Frame, HandObservation } from "./take";
import { meet, rayOf } from "./triangulate";
import type { Match } from "./triangulate";
import type { CameraRig, Pairing } from "./two-view-match";
import { refocused } from "./two-view-match";
import { add, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** At least this many of a hand's 21 points must meet for its turn to be trusted. */
const ENOUGH = 8;

const asVec = (point: Landmark): Vec3 => v(point.x, point.y, point.z);

const centreOf = (points: readonly Vec3[]): Vec3 =>
  scale(
    points.reduce((sum, point) => add(sum, point), v(0, 0, 0)),
    1 / Math.max(1, points.length),
  );

/** The hand's tracked shape turned to lie over where both cameras saw its points; as it was with too few. */
const turnedHand = (
  rig: CameraRig,
  hands: { mine: HandObservation; theirs: HandObservation },
  pairing: Pairing,
): HandObservation => {
  const { mine, theirs } = hands;
  const [pinA, pinB] = [
    refocused(pairing.pinhole, rig.focal.a),
    refocused(pairing.other.pinhole, rig.focal.b),
  ];
  const matches = new Map<number, Match>();
  mine.image.forEach((point, index) => {
    const other = theirs.image[index];
    if (other) {
      matches.set(index, { a: rayOf(point, pinA), b: rayOf(other, pinB) });
    }
  });
  const met = meet(matches, rig.pair);
  const indices = [...met.keys()].filter((index) => mine.world[index]);
  if (indices.length < ENOUGH) {
    return mine;
  }
  const shape = indices.map((index) => asVec(mine.world[index] ?? { x: 0, y: 0, z: 0 }));
  const seen = indices.map((index) => met.get(index) ?? v(0, 0, 0));
  const [shapeCentre, seenCentre] = [centreOf(shape), centreOf(seen)];
  const turn = turnBetween(
    shape.map((point, k) => ({
      a: sub(point, shapeCentre),
      b: sub(seen[k] ?? seenCentre, seenCentre),
    })),
  );
  const world = mine.world.map((point) => {
    const turned = add(apply(turn, sub(asVec(point), shapeCentre)), shapeCentre);
    return { ...point, x: turned.x, y: turned.y, z: turned.z };
  });
  return { ...mine, world };
};

/** A's hands, each one both cameras see turned to how they both see it. */
export const handsFromBoth = (
  rig: CameraRig,
  frame: Frame,
  pairing: Pairing,
): HandObservation[] => {
  const { other } = pairing;
  const mine = matchHands(frame);
  const theirs = matchHands({
    t: frame.t,
    pose: { image: other.image, world: other.world },
    hands: other.hands ?? [],
  });
  return frame.hands.map((hand) => {
    const side = (["left", "right"] as const).find((each) => mine[each] === hand);
    const seen = side && theirs[side];
    return seen ? turnedHand(rig, { mine: hand, theirs: seen }, pairing) : hand;
  });
};
