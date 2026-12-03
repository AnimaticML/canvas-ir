// The hands in a solve: which observed hand is which of the person's, and their points hung from the body's wrists.
import type { HandState } from "./body";
import { FINGERS, H, P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { PointsFilter } from "./filter";
import type { JointName, Joints, Proportions } from "./skeleton";
import type { Frame, HandObservation } from "./take";
import { add, distance, dot, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";
import { nth } from "./nth";

export type Side = "left" | "right";

export type Matched = { left?: HandObservation; right?: HandObservation };

/** From the tracker's world axes (x right, y down, z away) to body space (x right, y up, z toward the camera). */
export const toBody = (landmark: Landmark): Vec3 => v(landmark.x, -landmark.y, -landmark.z);

/** The side of the body's wrist a hand is nearest in the image, when it is near one; else the side it says. */
const sideOf = (
  hand: HandObservation,
  image: readonly Landmark[] | undefined,
): HandObservation["side"] => {
  if (!image) {
    return hand.side;
  }
  const w = nth(hand.image, H.wrist);
  const near = (i: number) => Math.hypot(w.x - nth(image, i).x, w.y - nth(image, i).y);
  const [left, right] = [near(P.leftWrist), near(P.rightWrist)];
  if (Math.min(left, right) >= 0.15) {
    return hand.side;
  }
  return left < right ? "left" : "right";
};

/** Which observed hand is which of the person's: by which of the body's wrists it is nearest in the image. */
export const matchHands = (frame: Frame): Matched => {
  const out: Matched = {};
  for (const hand of frame.hands) {
    const side = sideOf(hand, frame.pose?.image);
    const taken = side && out[side];
    if (side && (!taken || taken.score < hand.score)) {
      out[side] = hand;
    }
  }
  return out;
};

/** How bent a finger is, from the angles at its joints: 0 straight, 1 fully curled. */
const curlOf = (
  points: readonly Vec3[],
  finger: { name: keyof typeof FINGERS; chain: readonly number[] },
) => {
  const pts = [nth(points, H.wrist), ...finger.chain.map((i) => nth(points, i))];
  let bend = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const vecA = normalize(sub(nth(pts, i), nth(pts, i - 1)));
    const vecB = normalize(sub(nth(pts, i + 1), nth(pts, i)));
    bend += Math.acos(Math.max(-1, Math.min(1, dot(vecA, vecB))));
  }
  // A fist bends a finger about 250° along its joints; the thumb, less.
  return Math.min(1, bend / ((finger.name === "thumb" ? 150 : 250) * (Math.PI / 180)));
};

const curls = (points: readonly Vec3[]): HandState["curl"] => {
  const out = {} as Record<keyof typeof FINGERS, number>;
  for (const [name, chain] of Object.entries(FINGERS) as [
    keyof typeof FINGERS,
    readonly number[],
  ][]) {
    out[name] = curlOf(points, { name, chain });
  }
  return out;
};

/** What the hands are hung in: the frame's time, the person's proportions, and a filter for each hand. */
export interface Hanging {
  readonly t: number;
  readonly proportions: Proportions;
  readonly filters: { readonly left: PointsFilter | null; readonly right: PointsFilter | null };
}

/** One hand's 21 points, hung from its wrist at this person's hand size. */
const hangHand = (
  hanging: Hanging,
  hand: { side: Side; observed: HandObservation; wrist: Vec3 },
): HandState => {
  const { proportions } = hanging;
  const filter = hanging.filters[hand.side];
  const own = hand.observed.world.map(toBody);
  const metric = filter ? filter.next(own, hanging.t) : own;
  const k =
    proportions.hand /
    (distance(nth(metric, H.wrist), nth(metric, H.middleMcp)) || proportions.hand);
  const points = metric.map((vec) => add(hand.wrist, scale(sub(vec, nth(metric, H.wrist)), k)));
  return {
    side: hand.side,
    points,
    pinch: distance(nth(points, H.thumbTip), nth(points, H.indexTip)) / proportions.hand,
    curl: curls(points),
  };
};

/**
 * The hands' points, hung from the wrists; the joints with each seen hand's tip following its own points, so the hand
 * bone and the hand agree; and each hand's line across the knuckles.
 */
export const hangHands = (hanging: Hanging, matched: Matched, joints: Joints) => {
  const states: { left?: HandState; right?: HandState } = {};
  const palmAcross: { left?: Vec3; right?: Vec3 } = {};
  const tips: Partial<Record<JointName, Vec3>> = {};
  for (const side of ["left", "right"] as const) {
    const observed = matched[side];
    if (!observed) {
      continue;
    }
    const state = hangHand(hanging, { side, observed, wrist: joints[`${side}Wrist`] });
    palmAcross[side] = normalize(
      sub(nth(state.points, H.indexMcp), nth(state.points, H.pinkyMcp)),
      v(0, 0, 1),
    );
    tips[`${side}HandTip`] = nth(state.points, H.middleMcp);
    states[side] = state;
  }
  return { states, palmAcross, joints: { ...joints, ...tips } };
};

export type Hung = ReturnType<typeof hangHands>;

/** The hung hands carried along with their wrists to these joints, their shape and the way they point kept. */
export const moveHands = (hung: Hung, joints: Joints): Hung => {
  const states = { ...hung.states };
  const tips: Partial<Record<JointName, Vec3>> = {};
  for (const side of ["left", "right"] as const) {
    const state = states[side];
    if (!state) {
      continue;
    }
    const shift = sub(joints[`${side}Wrist`], hung.joints[`${side}Wrist`]);
    states[side] = { ...state, points: state.points.map((point) => add(point, shift)) };
    tips[`${side}HandTip`] = add(hung.joints[`${side}HandTip`], shift);
  }
  return { ...hung, states, joints: { ...joints, ...tips } };
};
