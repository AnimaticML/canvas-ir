// Several people in one camera's view. The pose tracker finds up to a few people in each image, in no lasting order;
// each is kept as the same person from frame to frame by where they are in the image, and each hand goes to the person
// whose wrist it is at. The first person seen stays first while they are in view: the one a take records, a room
// shares and two cameras give depth to. The others are solved and drawn beside them.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Frame, HandObservation, SeenPose } from "./take";

/** How far a person's middle may move from one frame to the next and still be them, in widths of the image. */
const STEP = 0.2;

/** How long someone out of sight is kept, in milliseconds; whoever is seen there after that is someone new. */
const FORGET = 1500;

/** How near a hand's wrist must be to a body's wrist to be that person's hand, in widths of the image. */
const REACH = 0.12;

/** One person's part of a frame: who they are, and the frame as if they were the only one in it. */
export interface PersonFrame {
  readonly id: number;
  readonly frame: Frame;
}

interface Track {
  readonly id: number;
  at: { x: number; y: number };
  seen: number;
}

const gap = (from: { x: number; y: number }, to: { x: number; y: number }): number =>
  Math.hypot(from.x - to.x, from.y - to.y);

/** The middle of a body in the image: of its shoulders and hips, as many as are in it. */
const middleOf = (pose: SeenPose): { x: number; y: number } => {
  const parts = [P.leftShoulder, P.rightShoulder, P.leftHip, P.rightHip]
    .map((index) => pose.image[index])
    .filter((point): point is Landmark => point !== undefined);
  const n = Math.max(1, parts.length);
  return {
    x: parts.reduce((sum, point) => sum + point.x, 0) / n,
    y: parts.reduce((sum, point) => sum + point.y, 0) / n,
  };
};

/** Who each pose is: each pair of person and pose nearest first, so two people crossing keep their own. */
const pairUp = (tracks: readonly Track[], middles: readonly { x: number; y: number }[]) => {
  const pairs = tracks.flatMap((track) =>
    middles.map((middle, index) => ({ track, index, apart: gap(track.at, middle) })),
  );
  pairs.sort((first, second) => first.apart - second.apart);
  const taken = new Map<number, Track>();
  const used = new Set<Track>();
  for (const { track, index, apart } of pairs) {
    if (apart < STEP && !taken.has(index) && !used.has(track)) {
      taken.set(index, track);
      used.add(track);
    }
  }
  return taken;
};

/** The pose whose wrist a hand is at, by index; null when it is at no one's. */
const ownerOf = (hand: HandObservation, poses: readonly SeenPose[]): number | null => {
  const wrist = hand.image[0];
  const apart = poses.map((pose) => {
    const near = [P.leftWrist, P.rightWrist].map((joint) => pose.image[joint]);
    return Math.min(...near.map((point) => (point && wrist ? gap(point, wrist) : Infinity)));
  });
  const nearest = Math.min(...apart);
  return nearest < REACH ? apart.indexOf(nearest) : null;
};

/** Keeps the people in a camera's view apart from frame to frame. */
export class People {
  private tracks: Track[] = [];

  private next = 0;

  /** Each person in view or lately out of it, the first seen first; a frame looking for one person is theirs alone. */
  split(frame: Frame): PersonFrame[] {
    if (!frame.others) {
      return [{ id: this.tracks[0]?.id ?? 0, frame }];
    }
    const poses = [...(frame.pose ? [frame.pose] : []), ...frame.others];
    const middles = poses.map(middleOf);
    this.tracks = this.tracks.filter((track) => frame.t - track.seen <= FORGET);
    const taken = pairUp(this.tracks, middles);
    const whose = poses.map((_pose, index) => taken.get(index) ?? this.added());
    for (const [index, track] of whose.entries()) {
      track.at = middles[index] ?? track.at;
      track.seen = frame.t;
    }
    // One person in view has every hand, as when the tracker looks for one.
    const owners = frame.hands.map((hand) => (poses.length > 1 ? ownerOf(hand, poses) : 0));
    return this.tracks.map((track) => {
      const index = whose.indexOf(track);
      const pose = poses[index];
      const hands = frame.hands.filter((_hand, each) => owners[each] === index);
      return { id: track.id, frame: { t: frame.t, ...(pose ? { pose } : {}), hands } };
    });
  }

  /** Forgets everyone: the next people seen are new. */
  reset(): void {
    this.tracks = [];
  }

  private added(): Track {
    const track = { id: this.next++, at: { x: 0, y: 0 }, seen: -Infinity };
    this.tracks.push(track);
    return track;
  }
}

/** The first person's frame with everyone else in view kept beside them, as a take records it. */
export const withPeople = (first: Frame, rest: readonly PersonFrame[]): Frame =>
  rest.length
    ? {
        ...first,
        people: rest.map(({ id, frame }) => ({
          id,
          ...(frame.pose ? { pose: frame.pose } : {}),
          hands: frame.hands,
        })),
      }
    : first;

/** Everyone else in a frame kept beside its first person, each as their own frame: the other way to `withPeople`. */
export const peopleIn = (frame: Frame): PersonFrame[] =>
  (frame.people ?? []).map(({ id, pose, hands }) => ({
    id,
    frame: { t: frame.t, ...(pose ? { pose } : {}), hands },
  }));
