import { expect, test } from "bun:test";
import { P } from "../src/landmarks";
import type { Landmark } from "../src/landmarks";
import { loadTake, saveTake } from "../src/take-save";
import type { Frame, Take } from "../src/take";
import { twoViewTake } from "../src/two-view-take";
import { swappedSides } from "../src/two-view-sides";
import { ViewTrack } from "../src/view-track";
import { length, sub, v } from "../src/vec";
import { CENTRE_B, TRUE_FOV, turnedBy, twoCameraTake } from "./two-camera-take";

/** The left wrist across the image in a frame of a camera's frames. */
const wristIn = (frames: readonly Frame[], index: number): number =>
  frames[index]?.pose?.image[P.leftWrist]?.x ?? Number.NaN;

test("a take with a second camera's frames is saved and read back with them", () => {
  const { take } = twoCameraTake();
  const sent = take.other?.frames ?? [];
  const read = loadTake(saveTake(take)).other?.frames ?? [];
  expect(read.length).toBe(sent.length);
  expect(wristIn(read, 3)).toBeCloseTo(wristIn(sent, 3), 4);
});

test("two cameras: the field of view is found, the scale comes from the height, and depth from both views", () => {
  const { take } = twoCameraTake();
  const both = twoViewTake(take, { height: 1.72 });
  if (!both) {
    throw new Error("not calibrated");
  }
  expect(Math.abs((both.camera.fov ?? 0) - TRUE_FOV)).toBeLessThan(2);
  const truth = length(CENTRE_B);
  expect(Math.abs(both.rig.baseline - truth) / truth).toBeLessThan(0.06);
});

test("two cameras: a hand turned wrong in depth is turned to how both cameras see it", () => {
  const { take, hands } = twoCameraTake();
  const hand = twoViewTake(take, { height: 1.72 })?.frames[20]?.hands[0];
  if (!hand) {
    throw new Error("no hand");
  }
  const shape = hand.world.map((point) => v(point.x, point.y, point.z));
  expect(turnedBy(shape, hands[20] ?? [])).toBeLessThan(8);
});

test("a camera's view between two of its frames is blended; one far from any frame is none", () => {
  const track = new ViewTrack();
  const view = (x: number) => ({
    image: [{ x, y: 0, z: 0, visibility: 1 }],
    world: [{ x, y: 0, z: 0 }],
    pinhole: { focalX: 1, aspect: 0.75 },
  });
  track.add(0, view(0));
  track.add(100, view(1));
  expect(track.at(25)?.image[0]?.x).toBeCloseTo(0.25, 6);
  expect(track.at(120)?.image[0]?.x).toBe(1);
  expect(track.at(400)).toBeNull();
  expect(track.at(-200)).toBeNull();
});

/** How far apart two points are. */
const apartIn = (world: readonly Landmark[], from: number, to: number): number => {
  const [start, end] = [world[from], world[to]];
  return start && end ? length(sub(v(start.x, start.y, start.z), v(end.x, end.y, end.z))) : 0;
};

test("two cameras: once the limb lengths are known, each joint down a limb is put at them", () => {
  const { take } = twoCameraTake();
  const both = twoViewTake(take, { height: 1.72 });
  const world = both?.frames[12]?.pose?.world ?? [];
  expect(apartIn(world, P.leftElbow, P.leftWrist)).toBeCloseTo(
    both?.rig.lengths?.forearm ?? Number.NaN,
    3,
  );
});

test("two cameras: how much later the other camera stamps the same moment is found", () => {
  // The take's second camera stamps each moment 40 ms after the first.
  const { take } = twoCameraTake();
  expect(Math.abs((twoViewTake(take, { height: 1.72 })?.offset ?? 0) - 40)).toBeLessThan(8);
});

/** A frame as a tracker gives it for a person it sees from behind: left and right swapped in the image. */
const sidesSwapped = (frame: Frame): Frame =>
  frame.pose
    ? {
        ...frame,
        pose: {
          image: swappedSides({ ...frame.pose, pinhole: PINHOLE }).image,
          world: frame.pose.world,
        },
      }
    : frame;

/** The take with its second camera's tracker swapping left and right in every frame. */
const withSidesSwapped = (take: Take): Take =>
  take.other
    ? { ...take, other: { ...take.other, frames: take.other.frames.map(sidesSwapped) } }
    : take;

const PINHOLE = { focalX: 1, aspect: 0.75 };

test("two cameras: a camera whose tracker swaps left and right is read the right way round", () => {
  const { take } = twoCameraTake();
  const right = twoViewTake(take, { height: 1.72 });
  const swapped = twoViewTake(withSidesSwapped(take), { height: 1.72 });
  const wristOf = (both: typeof right) => {
    const wrist = both?.frames[20]?.pose?.world[P.leftWrist];
    return wrist ? v(wrist.x, wrist.y, wrist.z) : v(Number.NaN, 0, 0);
  };
  expect(length(sub(wristOf(swapped), wristOf(right)))).toBeLessThan(0.02);
});

test("three cameras: each frame's body comes from every camera calibrated with this one", () => {
  const { take, third } = twoCameraTake();
  const pinhole = take.other?.pinhole ?? PINHOLE;
  const three = twoViewTake(
    { ...take, others: [{ peer: "c", pinhole, frames: third }] },
    { height: 1.72 },
  );
  const two = twoViewTake(take, { height: 1.72 });
  expect(three?.cameras).toBe(3);
  const wristOf = (both: typeof two) => {
    const wrist = both?.frames[30]?.pose?.world[P.leftWrist];
    return wrist ? v(wrist.x, wrist.y, wrist.z) : v(Number.NaN, 0, 0);
  };
  expect(length(sub(wristOf(three), wristOf(two)))).toBeLessThan(0.03);
}, 30_000);
