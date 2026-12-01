import { expect, test } from "bun:test";
import { calibrate, turnBetween } from "../src/epipolar";
import { closest } from "../src/triangulate";
import type { Match, Pinhole } from "../src/triangulate";
import { triangulateFrame } from "../src/two-view";
import { CameraRigCalibrator } from "../src/rig-calibrator";
import type { Pairing } from "../src/two-view-match";
import { nth } from "../src/nth";
import { P } from "../src/landmarks";
import type { Landmark } from "../src/landmarks";
import type { Frame } from "../src/take";
import { random } from "../src/seeded";
import { cross, distance, dot, length, mid, normalize, scale, sub, v } from "../src/vec";
import type { Vec3 } from "../src/vec";

const PINHOLE: Pinhole = { focalX: 0.5 / Math.tan((65 * Math.PI) / 360), aspect: 0.75 };

/** Camera B, 2.3 m to A's right and a little ahead, turned to look at the person 3 m in front of A. */
const CENTRE_B = v(2.1, -0.2, 0.9);

const axesOfB = (): readonly [Vec3, Vec3, Vec3] => {
  const ahead = normalize(sub(v(0, 0, 3), CENTRE_B));
  const right = normalize(cross(v(0, 1, 0), ahead));
  return [right, cross(ahead, right), ahead];
};

const inB = (point: Vec3): Vec3 => {
  const [right, down, ahead] = axesOfB();
  const rel = sub(point, CENTRE_B);
  return v(dot(right, rel), dot(down, rel), dot(ahead, rel));
};

const project = (point: Vec3, noise: number, rng: ReturnType<typeof random>): Landmark => ({
  x: 0.5 + (PINHOLE.focalX * point.x) / point.z + rng.gauss() * noise,
  y: 0.5 + (PINHOLE.focalX * point.y) / point.z / PINHOLE.aspect + rng.gauss() * noise,
  z: 0,
  visibility: 0.95,
});

/** A made-up body: 33 points about a meter across, 3 m ahead of A, moving from moment to moment. */
const bodyAt = (rng: ReturnType<typeof random>): Vec3[] =>
  Array.from({ length: 33 }, () => v(rng.gauss() * 0.4, rng.gauss() * 0.5, 3 + rng.gauss() * 0.3));

const ray = (point: Vec3): Vec3 => scale(point, 1 / point.z);

test("calibrates two cameras from matched rays: B's turn and the way it stands from A", () => {
  const rng = random(3);
  const points = Array.from({ length: 300 }, () =>
    v(rng.gauss() * 0.5, rng.gauss() * 0.5, 3 + rng.gauss() * 0.4),
  );
  const matches: Match[] = points.map((point) => ({ a: ray(point), b: ray(inB(point)) }));
  // A rough first turn, as from trackers whose depth is a guess: the points squashed in depth in each camera.
  const squash = (point: Vec3) => v(point.x, point.y, point.z / 3);
  const centre = v(0, 0, 3);
  const rough = turnBetween(
    points.map((point) => ({
      a: squash(sub(point, centre)),
      b: squash(sub(inB(point), inB(centre))),
    })),
  );
  const found = calibrate(matches, rough);
  expect(found?.inliers).toBeGreaterThan(0.95);
  const pair = found?.pair;
  if (!pair) {
    throw new Error("no calibration");
  }
  const truthT = inB(v(0, 0, 0));
  expect(dot(normalize(pair.translation), normalize(truthT))).toBeGreaterThan(0.999);
  const point = v(0.3, -0.4, 2.8);
  const hit = closest({ a: ray(point), b: ray(inB(point)) }, pair);
  expect(distance(hit?.point ?? v(0, 0, 0), scale(point, 1 / length(truthT)))).toBeLessThan(1e-3);
});

const hipsOf = (points: readonly Vec3[]): Vec3 =>
  mid(nth(points, P.leftHip), nth(points, P.rightHip));

/** The tracker's own world points: about the hips, right across, but their depth a guess, squashed to a third. */
const trackerWorld = (points: readonly Vec3[]): Landmark[] => {
  const hips = hipsOf(points);
  return points.map((point) => {
    const rel = sub(point, hips);
    return { x: rel.x, y: rel.y, z: rel.z / 3, visibility: 0.95 };
  });
};

const pairingOf = (points: readonly Vec3[], rng: ReturnType<typeof random>): Pairing => ({
  pinhole: PINHOLE,
  other: {
    image: points.map((point) => project(inB(point), 0.001, rng)),
    world: trackerWorld(points.map(inB)),
    pinhole: PINHOLE,
  },
});

const frameOf = (points: readonly Vec3[], rng: ReturnType<typeof random>): Frame => ({
  t: 0,
  pose: { image: points.map((point) => project(point, 0.001, rng)), world: trackerWorld(points) },
  hands: [],
});

test("learns how far apart the cameras are and gives each point its depth from both views", () => {
  const rng = random(11);
  const calibrator = new CameraRigCalibrator();
  for (let moment = 0; moment < 60; moment++) {
    const points = bodyAt(rng);
    calibrator.add(frameOf(points, rng), pairingOf(points, rng));
  }
  const rig = calibrator.calibrate();
  if (!rig) {
    throw new Error("no rig");
  }
  // The segments the scale comes from are squashed in depth, so the baseline is a little short of the truth.
  expect(Math.abs(rig.baseline - length(CENTRE_B)) / length(CENTRE_B)).toBeLessThan(0.25);
  const points = bodyAt(rng);
  const frame = triangulateFrame(rig, frameOf(points, rng), pairingOf(points, rng));
  const elbow = nth(frame.pose?.world ?? [], P.leftElbow);
  const truth = scale(
    sub(nth(points, P.leftElbow), hipsOf(points)),
    rig.baseline / length(CENTRE_B),
  );
  expect(distance(v(elbow.x, elbow.y, elbow.z), truth)).toBeLessThan(0.03);
  // Its moments, copied as a worker gets them, calibrate the same rig elsewhere.
  const copied = CameraRigCalibrator.from(structuredClone(calibrator.snapshot)).calibrate();
  expect(copied?.baseline).toBeCloseTo(rig.baseline, 6);
});
