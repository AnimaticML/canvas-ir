import { expect, test } from "bun:test";
import { CalibrationGuide } from "../src/calibration-guide";
import { P } from "../src/landmarks";
import type { Landmark } from "../src/landmarks";
import type { Frame } from "../src/take";
import { axisAngle, rotate, v } from "../src/vec";
import type { Vec3 } from "../src/vec";

type Shape = "down" | "out" | "up";

const WRISTS: Record<Shape, Vec3> = {
  down: v(0.2, 0, 0),
  out: v(0.75, -0.5, 0),
  up: v(0.2, -1.1, 0),
};

/** One side's points, for the person's left (x positive) as the tracker places them (y down). */
const sidePoints = (arms: Shape, squat: boolean): [number, Vec3][] => [
  [P.leftShoulder, v(0.2, -0.5, 0)],
  [P.leftWrist, WRISTS[arms]],
  [P.leftHip, v(0.1, 0, 0)],
  [P.leftKnee, v(0.1, 0.4, squat ? -0.4 : 0)],
  [P.leftAnkle, squat ? v(0.1, 0.45, -0.1) : v(0.1, 0.8, 0)],
];

/** The right side's index for a point of the left. */
const RIGHT: Record<number, number> = {
  [P.leftShoulder]: P.rightShoulder,
  [P.leftWrist]: P.rightWrist,
  [P.leftHip]: P.rightHip,
  [P.leftKnee]: P.rightKnee,
  [P.leftAnkle]: P.rightAnkle,
};

/** A person with their arms held so, turned round the vertical by `turn` degrees, knees bent or not. */
const person = (arms: Shape, options: { turn?: number; squat?: boolean } = {}): Frame => {
  const world: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0,
    y: 0,
    z: 0,
    visibility: 0.95,
  }));
  const turn = axisAngle(v(0, 1, 0), ((options.turn ?? 0) * Math.PI) / 180);
  for (const [index, at] of sidePoints(arms, options.squat ?? false)) {
    const mirrored = v(-at.x, at.y, at.z);
    world[index] = { ...rotate(turn, at), visibility: 0.95 };
    world[RIGHT[index] ?? index] = { ...rotate(turn, mirrored), visibility: 0.95 };
  }
  return { t: 0, pose: { image: world, world }, hands: [] };
};

test("the guide asks for each movement in turn until it has seen enough of each", () => {
  const guide = new CalibrationGuide();
  const asked: (string | undefined)[] = [];
  const steps: Frame[][] = [
    Array.from({ length: 4 }, () => person("out")),
    Array.from({ length: 4 }, () => person("up")),
    [person("down", { turn: -25 }), person("down", { turn: 25 })],
    Array.from({ length: 4 }, () => person("down", { squat: true })),
  ];
  for (const frames of steps) {
    asked.push(guide.next()?.id);
    frames.forEach((frame) => {
      guide.add(frame);
    });
  }
  expect(asked).toEqual(["out", "up", "turn", "squat"]);
  expect(guide.next()).toBeNull();
  expect(guide.covered).toBe(4);
});

test("standing still with the arms down shows none of the movements", () => {
  const guide = new CalibrationGuide();
  for (let k = 0; k < 20; k++) {
    guide.add(person("down"));
  }
  expect(guide.covered).toBe(0);
});
