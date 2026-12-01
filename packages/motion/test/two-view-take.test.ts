import { expect, test } from "bun:test";
import { turnBetween } from "../src/epipolar";
import { P } from "../src/landmarks";
import type { Landmark } from "../src/landmarks";
import { random } from "../src/seeded";
import { SCRIPTS } from "../src/scripts";
import { synthesize } from "../src/synthetic";
import { loadTake, saveTake } from "../src/take";
import type { Frame, HandObservation, Take } from "../src/take";
import { placeOf, rigAt } from "../src/camera-place";
import { refinedRig, twoViewTake } from "../src/two-view-take";
import { swappedSides } from "../src/two-view-sides";
import { ViewTrack } from "../src/view-track";
import { add, axisAngle, cross, dot, length, normalize, rotate, scale, sub, v } from "../src/vec";
import type { Vec3 } from "../src/vec";

const DEG = Math.PI / 180;

/** Where each landmark the test draws comes from in the skeleton. */
const LANDMARKS = {
  head: P.nose,
  leftShoulder: P.leftShoulder,
  rightShoulder: P.rightShoulder,
  leftElbow: P.leftElbow,
  rightElbow: P.rightElbow,
  leftWrist: P.leftWrist,
  rightWrist: P.rightWrist,
  leftHip: P.leftHip,
  rightHip: P.rightHip,
  leftKnee: P.leftKnee,
  rightKnee: P.rightKnee,
  leftAnkle: P.leftAnkle,
  rightAnkle: P.rightAnkle,
  leftToe: P.leftFootIndex,
  rightToe: P.rightFootIndex,
} as const;

const TRUE_FOV = 55;

const focalOf = (fov: number): number => 0.5 / Math.tan((fov * DEG) / 2);

/** A camera looking at `target` from `centre`: a point in camera A's frame to this camera's (x right, y down, z ahead). */
const cameraAt = (centre: Vec3, target: Vec3) => {
  const ahead = normalize(sub(target, centre));
  const right = normalize(cross(v(0, 1, 0), ahead));
  const down = cross(ahead, right);
  return (point: Vec3): Vec3 => {
    const rel = sub(point, centre);
    return v(dot(right, rel), dot(down, rel), dot(ahead, rel));
  };
};

/** Camera B: 70° round the person from A and a little higher, 3.2 m from them. */
const TARGET = v(0, 0.2, 3.2);

const CENTRE_B = v(3.2 * Math.sin(70 * DEG), -0.4, 3.2 - 3.2 * Math.cos(70 * DEG));

const inA = (point: Vec3): Vec3 => point;

const inB = cameraAt(CENTRE_B, TARGET);

/** Camera C, for three: 60° round the other way, a little higher than A. */
const inC = cameraAt(v(-3.2 * Math.sin(60 * DEG), -0.2, 3.2 - 3.2 * Math.cos(60 * DEG)), TARGET);

const rng = random(3);

const project = (point: Vec3): Landmark => ({
  x: 0.5 + (focalOf(TRUE_FOV) * point.x) / point.z + rng.gauss() * 0.0015,
  y: 0.5 + (focalOf(TRUE_FOV) * point.y) / point.z / 0.75 + rng.gauss() * 0.0015,
  z: 0,
  visibility: 0.95,
});

const blank = (): Landmark[] =>
  Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));

/** A tracker's world points about `about`: right across, their depth a guess, here squashed to a half. */
const placed = (point: Vec3, about: Vec3): Landmark => {
  const rel = sub(point, about);
  return { x: rel.x, y: rel.y, z: rel.z / 2, visibility: 0.95 };
};

/** The hand as its tracker gives it: the right shape about its middle, but turned wrong in depth by 35°. */
const handOf = (points: readonly Vec3[], camera: (point: Vec3) => Vec3): HandObservation => {
  const seen = points.map(camera);
  const middle = scale(
    seen.reduce((sum, point) => add(sum, point), v(0, 0, 0)),
    1 / seen.length,
  );
  const wrong = axisAngle(v(0, 1, 0), 35 * DEG);
  return {
    side: null,
    score: 0.95,
    image: seen.map(project),
    world: seen.map((point) => {
      const turned = rotate(wrong, sub(point, middle));
      return { x: turned.x, y: turned.y, z: turned.z };
    }),
  };
};

/** One moment as each camera's trackers report it. */
const seenBy = (
  camera: (point: Vec3) => Vec3,
  moment: { joints: Record<string, Vec3>; hand: readonly Vec3[] },
) => {
  const image = blank();
  const world = blank();
  const hips = camera(moment.joints.hips ?? v(0, 0, 3));
  for (const [joint, index] of Object.entries(LANDMARKS)) {
    const point = camera(moment.joints[joint] ?? v(0, 0, 3));
    image[index] = project(point);
    world[index] = placed(point, hips);
  }
  return { pose: { image, world }, hands: [handOf(moment.hand, camera)] };
};

/** A take of several movements seen by camera A, a field of view of 68° assumed, with camera B's frames beside it. */
const twoCameraTake = (): { take: Take; hands: Vec3[][]; third: Frame[] } => {
  const frames: Frame[] = [];
  const others: Frame[] = [];
  const third: Frame[] = [];
  const hands: Vec3[][] = [];
  const toCamera = (point: Vec3, root: Vec3) =>
    v(point.x + root.x, -(point.y + root.y), -(point.z + root.z));
  for (const name of ["Wave", "Joust", "Squat", "Reach and pinch"]) {
    const script = SCRIPTS.find((each) => each.name === name);
    for (const truth of script ? synthesize(script, { fps: 8 }).truth : []) {
      const t = frames.length * 125;
      const joints = Object.fromEntries(
        Object.entries(truth.joints).map(([joint, point]) => [joint, toCamera(point, truth.root)]),
      );
      const hand = truth.hands.left.map((point) => toCamera(point, truth.root));
      hands.push(hand);
      frames.push({ t, ...seenBy(inA, { joints, hand }) });
      others.push({ t: t + 40, ...seenBy(inB, { joints, hand }) });
      third.push({ t: t + 20, ...seenBy(inC, { joints, hand }) });
    }
  }
  const pinhole = { focalX: focalOf(68), aspect: 0.75 };
  const take: Take = {
    version: 1,
    name: "two cameras",
    setup: "phone-stand",
    camera: { width: 640, height: 480, facing: "user", fov: 68 },
    created: "2026-12-01T00:00:00Z",
    frames,
    other: { peer: "b", pinhole, frames: others },
  };
  return { take, hands, third };
};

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

const centreOf = (points: readonly Vec3[]): Vec3 =>
  scale(
    points.reduce((sum, point) => add(sum, point), v(0, 0, 0)),
    1 / points.length,
  );

/** How far, in degrees, a shape is turned from the same points as they really lie, about their middles. */
const turnedBy = (shape: readonly Vec3[], truth: readonly Vec3[]): number => {
  const [shapeCentre, truthCentre] = [centreOf(shape), centreOf(truth)];
  const turn = turnBetween(
    shape.map((point, k) => ({
      a: sub(point, shapeCentre),
      b: sub(truth[k] ?? truthCentre, truthCentre),
    })),
  );
  const trace = [0, 1, 2].reduce((sum, k) => sum + (turn[k]?.[k] ?? 1), 0);
  return Math.acos(Math.min(1, (trace - 1) / 2)) / DEG;
};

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
