// What to ask a person to do while two cameras calibrate. The pair, and above all the cameras' fields of view, are
// only found from a body seen in many shapes (rig-calibrator.ts): arms out and up, turned, crouched. The guide watches
// the moments the calibration keeps and names the first of these it hasn't seen enough of.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Frame } from "./take";

export interface Movement {
  readonly id: "out" | "up" | "turn" | "squat";
  /** What to ask, as an instruction. */
  readonly text: string;
}

export const MOVEMENTS: readonly Movement[] = [
  { id: "out", text: "hold your arms out to the sides, then bring them in" },
  { id: "up", text: "raise both arms over your head and lower them" },
  { id: "turn", text: "turn slowly to one side and back" },
  { id: "squat", text: "squat down and stand up" },
];

/** How many moments of each movement are enough. */
const ENOUGH = 4;

/** How far the shoulders must turn, between the least and most turned moments, in degrees. */
const TURN = 40;

const DEG = 180 / Math.PI;

type Points = readonly Landmark[];

const point = (world: Points, index: number): Landmark => world[index] ?? { x: 0, y: 0, z: 0 };

/** Whether the tracker is sure of all these points. */
const sure = (world: Points, indices: readonly number[]): boolean =>
  indices.every((index) => (world[index]?.visibility ?? 0) >= 0.6);

/** A wrist held out level with its shoulder, well away from it. Axes as the tracker's: y down. */
const armOut = (world: Points, shoulder: number, wrist: number): boolean => {
  const [from, to] = [point(world, shoulder), point(world, wrist)];
  return (
    sure(world, [shoulder, wrist]) && Math.abs(to.x - from.x) > 0.4 && Math.abs(to.y - from.y) < 0.2
  );
};

const armUp = (world: Points, shoulder: number, wrist: number): boolean =>
  sure(world, [shoulder, wrist]) && point(world, wrist).y < point(world, shoulder).y - 0.15;

/** The angle at a knee, in degrees: 180 straight. */
const kneeAngle = (
  world: Points,
  [hip, knee, ankle]: readonly [number, number, number],
): number => {
  if (!sure(world, [hip, knee, ankle])) {
    return 180;
  }
  const [top, middle, bottom] = [point(world, hip), point(world, knee), point(world, ankle)];
  const upper = { x: top.x - middle.x, y: top.y - middle.y, z: top.z - middle.z };
  const lower = { x: bottom.x - middle.x, y: bottom.y - middle.y, z: bottom.z - middle.z };
  const along = upper.x * lower.x + upper.y * lower.y + upper.z * lower.z;
  const lengths = Math.hypot(upper.x, upper.y, upper.z) * Math.hypot(lower.x, lower.y, lower.z);
  return lengths > 0 ? Math.acos(Math.max(-1, Math.min(1, along / lengths))) * DEG : 180;
};

/** Which way the line across the shoulders points, round the vertical, in degrees. */
const shouldersTurn = (world: Points): number => {
  const [left, right] = [point(world, P.leftShoulder), point(world, P.rightShoulder)];
  return Math.atan2(left.z - right.z, Math.abs(left.x - right.x)) * DEG;
};

export class CalibrationGuide {
  private readonly seen = { out: 0, up: 0, squat: 0 };

  private turns = { least: Infinity, most: -Infinity };

  /** Notes what a moment the calibration kept shows. */
  add(frame: Frame): void {
    const world = frame.pose?.world;
    if (!world) {
      return;
    }
    const both = (test: (points: Points, shoulder: number, wrist: number) => boolean) =>
      test(world, P.leftShoulder, P.leftWrist) && test(world, P.rightShoulder, P.rightWrist);
    this.seen.out += both(armOut) ? 1 : 0;
    this.seen.up += both(armUp) ? 1 : 0;
    const knees = [
      kneeAngle(world, [P.leftHip, P.leftKnee, P.leftAnkle]),
      kneeAngle(world, [P.rightHip, P.rightKnee, P.rightAnkle]),
    ];
    this.seen.squat += Math.max(...knees) < 120 ? 1 : 0;
    const turn = shouldersTurn(world);
    this.turns = { least: Math.min(this.turns.least, turn), most: Math.max(this.turns.most, turn) };
  }

  private done(movement: Movement): boolean {
    return movement.id === "turn"
      ? this.turns.most - this.turns.least >= TURN
      : this.seen[movement.id] >= ENOUGH;
  }

  /** The first movement not yet seen enough, or null once all have been. */
  next(): Movement | null {
    return MOVEMENTS.find((movement) => !this.done(movement)) ?? null;
  }

  /** How many of the movements have been seen enough. */
  get covered(): number {
    return MOVEMENTS.filter((movement) => this.done(movement)).length;
  }

  clear(): void {
    this.seen.out = 0;
    this.seen.up = 0;
    this.seen.squat = 0;
    this.turns = { least: Infinity, most: -Infinity };
  }
}
