// The fingers of a clip (clip.ts): three joints down each finger and the thumb, children of the hand, their offsets from
// an open hand at rest at the person's hand size (synth-hand.ts), and each turned, frame by frame, the way the solved
// hand's points run. Where a hand wasn't seen its fingers stay as at rest, turning with the hand.
import type { Body } from "./body";
import { REST_FRAMES } from "./bone-frames";
import { FINGERS, H } from "./landmarks";
import type { Finger } from "./landmarks";
import { nth } from "./nth";
import { restPose } from "./skeleton";
import type { BoneName, Proportions } from "./skeleton";
import { handPoints } from "./synth-hand";
import { conjugate, frame, normalize, qmul, sub } from "./vec";
import type { Quat, Vec3 } from "./vec";

type Side = "left" | "right";

/** A finger joint's name: its side, its finger, and 1 at the knuckle to 3 nearest the tip. */
export type FingerJoint = `${Side}${Capitalize<Finger>}${1 | 2 | 3}`;

interface FingerSegment {
  readonly name: FingerJoint;
  readonly side: Side;
  /** The hand points it runs from and to. */
  readonly from: number;
  readonly to: number;
  /** 1 at the knuckle, 2 and 3 toward the tip. */
  readonly segment: 1 | 2 | 3;
}

/** One finger's three joints on one side, from the knuckle out. */
const segmentsOf = (side: Side, finger: Finger): FingerSegment[] =>
  ([1, 2, 3] as const).map((segment) => ({
    name: `${side}${finger.charAt(0).toUpperCase()}${finger.slice(1)}${String(segment)}` as FingerJoint,
    side,
    from: nth(FINGERS[finger], segment - 1),
    to: nth(FINGERS[finger], segment),
    segment,
  }));

/** Every finger joint, each after its parent. */
export const FINGER_SEGMENTS: readonly FingerSegment[] = (["left", "right"] as const).flatMap(
  (side) => (Object.keys(FINGERS) as Finger[]).flatMap((finger) => segmentsOf(side, finger)),
);

/** An open hand's points at rest, for a person of these proportions. */
const restHand = (side: Side, proportions: Proportions | undefined): Vec3[] => {
  const rest = restPose(proportions);
  const wrist = rest[`${side}Wrist`];
  const size = proportions?.hand ?? 0.095;
  return handPoints(side, { frame: REST_FRAMES[`${side}Hand`], wrist, size });
};

/** A finger segment's frame: along it, turned by the line across the knuckles. */
const segmentFrame = (points: readonly Vec3[], segment: FingerSegment): Quat =>
  frame(
    sub(nth(points, segment.to), nth(points, segment.from)),
    normalize(sub(nth(points, H.indexMcp), nth(points, H.pinkyMcp))),
  );

/** Each finger joint's place from its parent at rest, and where the tip is from the last. */
export const fingerOffsets = (proportions: Proportions | undefined) => {
  const hands = { left: restHand("left", proportions), right: restHand("right", proportions) };
  return FINGER_SEGMENTS.map((segment) => {
    const points = hands[segment.side];
    const start = segment.segment === 1 ? nth(points, H.wrist) : nth(points, segment.from - 1);
    const offset = sub(nth(points, segment.from), start);
    const end =
      segment.segment === 3 ? sub(nth(points, segment.to), nth(points, segment.from)) : null;
    return { segment, offset, end };
  });
};

/** Each finger joint's turn from rest in body space, the hand's own where the hand wasn't seen. */
const fingerTurns = (body: Body, rest: ReturnType<typeof restFrames>): Quat[] =>
  FINGER_SEGMENTS.map((segment, k) => {
    const hand = body.hands[segment.side];
    const handBone: BoneName = `${segment.side}Hand`;
    return hand
      ? qmul(segmentFrame(hand.points, segment), conjugate(nth(rest, k)))
      : body.rotations[handBone];
  });

/** Each finger segment's frame at rest. */
const restFrames = (proportions: Proportions | undefined): Quat[] => {
  const hands = { left: restHand("left", proportions), right: restHand("right", proportions) };
  return FINGER_SEGMENTS.map((segment) => segmentFrame(hands[segment.side], segment));
};

/** Each finger joint's rotation relative to its parent, in FINGER_SEGMENTS' order, for each body. */
export const fingerLocals = (bodies: readonly Body[]): Quat[][] => {
  const rest = restFrames(bodies[0]?.proportions);
  return bodies.map((body) => {
    const turns = fingerTurns(body, rest);
    return FINGER_SEGMENTS.map((segment, k) => {
      const parent =
        segment.segment === 1 ? body.rotations[`${segment.side}Hand`] : nth(turns, k - 1);
      return qmul(conjugate(parent), nth(turns, k));
    });
  });
};
