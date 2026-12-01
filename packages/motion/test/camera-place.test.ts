import { expect, test } from "bun:test";
import { apply } from "../src/linalg";
import { focalOf, fovOf, ownPlace, placeOf, rigAt, withOwnFov } from "../src/camera-place";
import type { CameraRig } from "../src/two-view-match";
import { add, dot, sub, v } from "../src/vec";
import type { Vec3 } from "../src/vec";

const PINHOLE = { focalX: focalOf(60), aspect: 9 / 16 };

/** Camera B a metre and a half to the right, turned 50° to look back across at the person. */
const turn = (degrees: number) => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return [
    [cos, 0, sin],
    [0, 1, 0],
    [-sin, 0, cos],
  ];
};

const RIG: CameraRig = {
  pair: { rotation: turn(50), translation: v(-1.2, 0.1, 0.6) },
  baseline: Math.hypot(1.2, 0.1, 0.6),
  inliers: 0.9,
  focal: { a: 1.05, b: 0.95 },
  stretch: 0.03,
};

const flip = (point: Vec3): Vec3 => v(point.x, -point.y, -point.z);

test("a point is where the placed camera sees it", () => {
  const place = placeOf(RIG, PINHOLE);
  const [across, upward, back] = place.axes;
  for (const point of [v(0, 0.3, 2.5), v(-0.4, -0.6, 3), v(0.2, 0.9, 2)]) {
    const inB = flip(add(apply(RIG.pair.rotation, point), RIG.pair.translation));
    const off = sub(flip(point), place.position);
    expect(dot(off, across)).toBeCloseTo(inB.x, 9);
    expect(dot(off, upward)).toBeCloseTo(inB.y, 9);
    expect(dot(off, back)).toBeCloseTo(inB.z, 9);
  }
});

test("placing a camera and reading its rig back gives the rig", () => {
  const back = rigAt(RIG, placeOf(RIG, PINHOLE), PINHOLE);
  expect(back.baseline).toBeCloseTo(RIG.baseline, 9);
  expect(back.focal.b).toBeCloseTo(RIG.focal.b, 9);
  const flat = (matrix: CameraRig["pair"]["rotation"]) => matrix.flat();
  const turned = flat(back.pair.rotation);
  flat(RIG.pair.rotation).forEach((value, i) => {
    expect(turned[i]).toBeCloseTo(value, 9);
  });
  expect(back.pair.translation.x).toBeCloseTo(RIG.pair.translation.x, 9);
  expect(back.pair.translation.z).toBeCloseTo(RIG.pair.translation.z, 9);
});

test("moving and widening a camera changes its rig so", () => {
  const place = placeOf(RIG, PINHOLE);
  const moved = rigAt(
    RIG,
    { ...place, position: add(place.position, v(0, 0.5, 0)), fov: 70 },
    PINHOLE,
  );
  expect(placeOf(moved, PINHOLE).position.y).toBeCloseTo(place.position.y + 0.5, 9);
  expect(placeOf(moved, PINHOLE).fov).toBeCloseTo(70, 9);
  expect(ownPlace(PINHOLE, withOwnFov(RIG, 55, PINHOLE)).fov).toBeCloseTo(55, 9);
  expect(fovOf(focalOf(42))).toBeCloseTo(42, 9);
});
