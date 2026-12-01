import { expect, test } from "bun:test";
import { P } from "../src/landmarks";
import type { Landmark } from "../src/landmarks";
import { People } from "../src/people";
import type { Frame, HandObservation, SeenPose } from "../src/take";

/** A body standing at `x` across the image, with its wrists either side of it. */
const bodyAt = (x: number): SeenPose => {
  const image: Landmark[] = Array.from({ length: 33 }, () => ({ x, y: 0.5, z: 0 }));
  image[P.leftWrist] = { x: x + 0.1, y: 0.6, z: 0 };
  image[P.rightWrist] = { x: x - 0.1, y: 0.6, z: 0 };
  return { image, world: image };
};

const handAt = (x: number): HandObservation => ({
  side: null,
  score: 0.9,
  image: [{ x, y: 0.6, z: 0 }],
  world: [],
});

/** What the tracker gives: the people in whatever order it found them, and the hands. */
const frameOf = (t: number, places: readonly number[], hands: readonly number[] = []): Frame => {
  const [first, ...rest] = places.map(bodyAt);
  return { t, ...(first ? { pose: first } : {}), others: rest, hands: hands.map(handAt) };
};

const middle = (frame: Frame): number => frame.pose?.image[P.leftHip]?.x ?? Number.NaN;

test("people: each stays who they are as they move, whichever order the tracker finds them in", () => {
  const people = new People();
  people.split(frameOf(0, [0.3, 0.7]));
  const swapped = people.split(frameOf(33, [0.72, 0.32]));
  expect(swapped.map((person) => person.id)).toEqual([0, 1]);
  expect(swapped.map((person) => middle(person.frame))).toEqual([0.32, 0.72]);
});

test("people: each hand goes to the person whose wrist it is at", () => {
  const people = new People();
  const [left, right] = people.split(frameOf(0, [0.3, 0.7], [0.4, 0.6, 0.2]));
  expect(left?.frame.hands.map((hand) => hand.image[0]?.x)).toEqual([0.4, 0.2]);
  expect(right?.frame.hands.map((hand) => hand.image[0]?.x)).toEqual([0.6]);
});

test("people: the first stays first out of sight a moment, and someone far off is someone new", () => {
  const people = new People();
  people.split(frameOf(0, [0.3]));
  const away = people.split(frameOf(500, [0.8]));
  expect(away.map((person) => person.id)).toEqual([0, 1]);
  expect(away[0]?.frame.pose).toBeUndefined();
  const later = people.split(frameOf(1800, [0.8]));
  expect(later.map((person) => person.id)).toEqual([1]);
});

test("people: a frame from a tracker looking for one person is that person's alone", () => {
  const frame: Frame = { t: 0, pose: bodyAt(0.5), hands: [handAt(0.9)] };
  expect(new People().split(frame)).toEqual([{ id: 0, frame }]);
});
