// The hands from every camera. The hand tracker's own shape of a hand is good (its fingers' bends and lengths); what
// one camera can't tell is how the hand is turned in depth. So where two or more cameras see a hand, its points are met
// from all their views (meetLines in triangulate.ts) and the tracker's shape is turned, as one piece, to lie over them
// best. A hand this camera doesn't see but another does is taken from that one: its shape turned into this camera's
// axes, put at the body's wrist as the cameras met it, and drawn into this camera's image there.
import { turnBetween } from "./epipolar";
import { apply, transpose } from "./linalg";
import { H, P } from "./landmarks";
import type { Landmark } from "./landmarks";
import { matchHands } from "./solve-hands";
import type { Matched } from "./solve-hands";
import type { Frame, HandObservation } from "./take";
import { meetLines, rayOf } from "./triangulate";
import type { Line, Pinhole } from "./triangulate";
import type { CameraRig, View } from "./two-view-match";
import { refocused } from "./two-view-match";
import { add, cross, length, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** At least this many of a hand's 21 points must meet for its turn to be trusted. */
const ENOUGH = 8;

/** A point whose rays miss it by more than this share of its distance is not trusted. */
const MISS = 0.04;

const SIDES = ["left", "right"] as const;

type Side = (typeof SIDES)[number];

/** Another camera calibrated with this one, and its view of the moment, left and right put right. */
interface HandPeer {
  readonly rig: CameraRig;
  readonly other: View;
}

/** A hand one camera sees, as lines from it in this camera's frame, by point. */
interface Seen {
  readonly hand: HandObservation;
  readonly lines: readonly Line[];
  /** Turns a direction in the camera's axes into this camera's. */
  readonly back: (direction: Vec3) => Vec3;
}

const asVec = (point: Landmark): Vec3 => v(point.x, point.y, point.z);

const centreOf = (points: readonly Vec3[]): Vec3 =>
  scale(
    points.reduce((sum, point) => add(sum, point), v(0, 0, 0)),
    1 / Math.max(1, points.length),
  );

const handsOf = (view: View, t: number): Matched =>
  matchHands({ t, pose: { image: view.image, world: view.world }, hands: view.hands ?? [] });

/** This camera's hand, as lines from its centre. */
const ownSeen = (hand: HandObservation, pinhole: Pinhole): Seen => ({
  hand,
  lines: hand.image.map((point) => ({ from: v(0, 0, 0), along: normalize(rayOf(point, pinhole)) })),
  back: (direction) => direction,
});

/** Another camera's hand, as lines from its centre in this camera's frame. */
const peerSeen = (hand: HandObservation, peer: HandPeer): Seen => {
  const turnBack = transpose(peer.rig.pair.rotation);
  const centre = scale(apply(turnBack, peer.rig.pair.translation), -1);
  const pinhole = refocused(peer.other.pinhole, peer.rig.focal.b);
  return {
    hand,
    lines: hand.image.map((point) => ({
      from: centre,
      along: normalize(apply(turnBack, rayOf(point, pinhole))),
    })),
    back: (direction) => apply(turnBack, direction),
  };
};

/** How far a point is from a line. */
const offLine = (point: Vec3, line: Line): number =>
  length(cross(sub(point, line.from), line.along));

/** Each hand point where the lines of every camera that sees it pass nearest, when they all pass near. */
const metPoints = (seen: readonly Seen[]): Map<number, Vec3> => {
  const out = new Map<number, Vec3>();
  for (let index = 0; index < 21; index++) {
    const lines = seen.flatMap((each) => each.lines[index] ?? []);
    const point = meetLines(lines);
    if (point && lines.every((line) => offLine(point, line) < MISS * length(point))) {
      out.set(index, point);
    }
  }
  return out;
};

/** The hand's shape in this camera's axes, around its own middle. */
const shapeOf = (seen: Seen): Vec3[] => seen.hand.world.map((point) => seen.back(asVec(point)));

/** The shape turned, about its middle, to lie over the points met; as it was with too few. */
const turnedOnto = (shape: readonly Vec3[], met: ReadonlyMap<number, Vec3>): Vec3[] => {
  const indices = [...met.keys()].filter((index) => shape[index]);
  if (indices.length < ENOUGH) {
    return [...shape];
  }
  const from = indices.map((index) => shape[index] ?? v(0, 0, 0));
  const onto = indices.map((index) => met.get(index) ?? v(0, 0, 0));
  const [fromCentre, ontoCentre] = [centreOf(from), centreOf(onto)];
  const turn = turnBetween(
    from.map((point, k) => ({
      a: sub(point, fromCentre),
      b: sub(onto[k] ?? ontoCentre, ontoCentre),
    })),
  );
  return shape.map((point) => add(apply(turn, sub(point, fromCentre)), fromCentre));
};

const withWorld = (hand: HandObservation, world: readonly Vec3[]): HandObservation => ({
  ...hand,
  world: world.map((point, index) => ({
    ...hand.world[index],
    x: point.x,
    y: point.y,
    z: point.z,
  })),
});

/** Where a point in this camera's frame is in its image. */
const project = (point: Vec3, pinhole: Pinhole): Landmark => ({
  x: 0.5 + (pinhole.focalX * point.x) / point.z,
  y: 0.5 + (pinhole.focalX * point.y) / (point.z * pinhole.aspect),
  z: 0,
});

/** A hand another camera saw, as this camera would: its shape put at the body's wrist, and drawn into the image. */
const borrowed = (
  seen: Seen,
  at: { side: Side; wrist: Vec3; pinhole: Pinhole },
  met: Map<number, Vec3>,
) => {
  const shape = turnedOnto(shapeOf(seen), met);
  const wristShape = shape[H.wrist] ?? v(0, 0, 0);
  const image = shape.map((point) => project(add(at.wrist, sub(point, wristShape)), at.pinhole));
  return { ...withWorld(seen.hand, shape), side: at.side, image };
};

/** Every camera's view of each of the person's hands, this camera's first, with the peers' left and right put right. */
const seenBySide = (frame: Frame, pinhole: Pinhole, peers: readonly HandPeer[]) => {
  const mine = matchHands(frame);
  const theirs = peers.map((peer) => ({ peer, hands: handsOf(peer.other, frame.t) }));
  return (side: Side): Seen[] => [
    ...(mine[side] ? [ownSeen(mine[side], pinhole)] : []),
    ...theirs.flatMap(({ peer, hands }) => {
      const hand = hands[side];
      return hand ? [peerSeen(hand, peer)] : [];
    }),
  ];
};

/**
 * This camera's hands, each one two or more cameras see turned to how they all see it, and each one only others see
 * added from theirs, at the body's wrist (`points`, in this camera's frame, as the cameras met them).
 */
export const handsFromAll = (
  frame: Frame,
  points: ReadonlyMap<number, Vec3>,
  cameras: { pinhole: Pinhole; peers: readonly HandPeer[] },
): HandObservation[] => {
  const first = cameras.peers[0];
  if (!first) {
    return [...frame.hands];
  }
  const pinhole = refocused(cameras.pinhole, first.rig.focal.a);
  const bySide = seenBySide(frame, pinhole, cameras.peers);
  const mine = matchHands(frame);
  const own = frame.hands.map((hand) => {
    const side = SIDES.find((each) => mine[each] === hand);
    const seen = side ? bySide(side) : [];
    const ownSeen = seen[0];
    return ownSeen && seen.length > 1
      ? withWorld(hand, turnedOnto(shapeOf(ownSeen), metPoints(seen)))
      : hand;
  });
  const added = SIDES.flatMap((side) => {
    const seen = bySide(side);
    const wrist = points.get(side === "left" ? P.leftWrist : P.rightWrist);
    const best = seen[0];
    return mine[side] || !best || !wrist
      ? []
      : [borrowed(best, { side, wrist, pinhole }, metPoints(seen))];
  });
  return [...own, ...added];
};
