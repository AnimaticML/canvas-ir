// A take of scripted movements seen by two cameras (and frames for a third), as their trackers would report them, for
// the two-camera tests.
import { turnBetween } from "../src/epipolar";
import { P } from "../src/landmarks";
import type { Landmark } from "../src/landmarks";
import { random } from "../src/seeded";
import { SCRIPTS } from "../src/scripts";
import { synthesize } from "../src/synthetic";
import type { Frame, HandObservation, Take } from "../src/take";
import { add, axisAngle, cross, dot, normalize, rotate, scale, sub, v } from "../src/vec";
import type { Vec3 } from "../src/vec";

export const DEG = Math.PI / 180;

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

export const TRUE_FOV = 55;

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

export const CENTRE_B = v(3.2 * Math.sin(70 * DEG), -0.4, 3.2 - 3.2 * Math.cos(70 * DEG));

export const inA = (point: Vec3): Vec3 => point;

export const inB = cameraAt(CENTRE_B, TARGET);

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
export const seenBy = (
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
export const twoCameraTake = (): {
  take: Take;
  hands: Vec3[][];
  third: Frame[];
  joints: Record<string, Vec3>[];
} => {
  const frames: Frame[] = [];
  const others: Frame[] = [];
  const third: Frame[] = [];
  const hands: Vec3[][] = [];
  const bodies: Record<string, Vec3>[] = [];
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
      bodies.push(joints);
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
  return { take, hands, third, joints: bodies };
};

const centreOf = (points: readonly Vec3[]): Vec3 =>
  scale(
    points.reduce((sum, point) => add(sum, point), v(0, 0, 0)),
    1 / points.length,
  );

/** How far, in degrees, a shape is turned from the same points as they really lie, about their middles. */
export const turnedBy = (shape: readonly Vec3[], truth: readonly Vec3[]): number => {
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
