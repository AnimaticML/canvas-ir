import { expect, test } from "bun:test";
import { placeOf, rigAt } from "../src/camera-place";
import { P } from "../src/landmarks";
import { levelTurn } from "../src/level";
import type { Frame } from "../src/take";
import { metCoverage, metShare } from "../src/two-view-coverage";
import { refinedRig, twoViewTake } from "../src/two-view-take";
import { add, axisAngle, length, rotate, scale, sub, v } from "../src/vec";
import type { Vec3 } from "../src/vec";
import { CENTRE_B, DEG, turnedBy, twoCameraTake } from "./two-camera-take";

const PINHOLE = { focalX: 1, aspect: 0.75 };

test("two cameras: the other camera is drawn where it stands, and a rig corrected by hand is used replayed", () => {
  const { take } = twoCameraTake();
  const both = twoViewTake(take, { height: 1.72 });
  const peer = both?.peers[0];
  if (!both || !peer) {
    throw new Error("not calibrated");
  }
  const place = placeOf(peer.rig, peer.pinhole);
  const truth = v(CENTRE_B.x, -CENTRE_B.y, -CENTRE_B.z);
  expect(length(sub(place.position, truth)) / length(truth)).toBeLessThan(0.08);
  const further = rigAt(peer.rig, { ...place, position: scale(place.position, 1.2) }, peer.pinhole);
  const corrected = twoViewTake(take, { height: 1.72, rigs: new Map([[peer.peer, further]]) });
  expect(corrected?.rig.baseline).toBeCloseTo(both.rig.baseline * 1.2, 6);
  expect(twoViewTake(take, { height: 1.72 })).toBe(both);
});

/** How far apart a hand's wrist and the body's are in the image. */
const wristGap = (frame: Frame | undefined): number => {
  const [hand, body] = [frame?.hands[0]?.image[0], frame?.pose?.image[P.leftWrist]];
  return hand && body ? Math.hypot(hand.x - body.x, hand.y - body.y) : Number.NaN;
};

const handTurn = (frame: Frame | undefined, truth: readonly Vec3[]): number =>
  turnedBy(
    (frame?.hands[0]?.world ?? []).map((point) => v(point.x, point.y, point.z)),
    truth,
  );

test("hands: one this camera doesn't see is taken from the others, at the body's wrist, turned as they see it", () => {
  const { take, hands, third } = twoCameraTake();
  const unseen = { ...take, frames: take.frames.map((frame) => ({ ...frame, hands: [] })) };
  const pinhole = take.other?.pinhole ?? PINHOLE;
  const two = twoViewTake(unseen, { height: 1.72 })?.frames[20];
  expect(two?.hands[0]?.side).toBe("left");
  expect(wristGap(two)).toBeLessThan(0.02);
  const others = [{ peer: "c", pinhole, frames: third }];
  const three = twoViewTake({ ...unseen, others }, { height: 1.72 });
  expect(handTurn(three?.frames[20], hands[20] ?? [])).toBeLessThan(8);
}, 30_000);

test("two cameras: a camera put roughly by hand is fitted again from there", () => {
  const { take } = twoCameraTake();
  const peer = twoViewTake(take, { height: 1.72 })?.peers[0];
  if (!peer) {
    throw new Error("not calibrated");
  }
  const place = placeOf(peer.rig, peer.pinhole);
  const [across, upward, back] = place.axes;
  const turn = axisAngle(upward, 12 * DEG);
  const rough = rigAt(
    peer.rig,
    {
      ...place,
      position: add(place.position, v(0.3, 0.1, -0.25)),
      axes: [rotate(turn, across), upward, rotate(turn, back)],
    },
    peer.pinhole,
  );
  const refined = refinedRig(take, { height: 1.72 }, { ...peer, rig: rough });
  const where = (rig: typeof refined) =>
    rig ? placeOf(rig, peer.pinhole).position : v(Number.NaN, 0, 0);
  expect(length(sub(where(rough), place.position))).toBeGreaterThan(0.35);
  expect(length(sub(where(refined), place.position))).toBeLessThan(0.05);
}, 30_000);

test("two cameras: how much of each part of the body got its depth from both is told", () => {
  const { take } = twoCameraTake();
  const both = twoViewTake(take, { height: 1.72 });
  const covered = metCoverage(take.frames, both?.frames ?? []);
  expect(covered.arms).toBeGreaterThan(0.9);
  expect(covered.legs).toBeGreaterThan(0.9);
  const frame = take.frames[3];
  expect(frame && metShare(frame, frame).arms).toBe(0);
});

test("two cameras: depth met from a camera tilted on its stand is turned level, as its motion sensor says", () => {
  const { take } = twoCameraTake();
  const upward = rotate(axisAngle(v(1, 0, 0), 10 * DEG), v(0, -1, 0));
  const tilted = { ...take, camera: { ...take.camera, up: upward } };
  const [level, turned] = [
    twoViewTake(take, { height: 1.72 }),
    twoViewTake(tilted, { height: 1.72 }),
  ];
  const wrist = (frame: Frame | undefined): Vec3 => {
    const point = frame?.pose?.world[P.leftWrist];
    return point ? v(point.x, -point.y, -point.z) : v(0, 0, 0);
  };
  const turn = levelTurn(upward);
  const [before, after] = [wrist(level?.frames[5]), wrist(turned?.frames[5])];
  expect(length(sub(after, rotate(turn, before)))).toBeLessThan(1e-9);
  expect(length(sub(after, before))).toBeGreaterThan(0.01);
});
