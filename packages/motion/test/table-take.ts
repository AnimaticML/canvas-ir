// A made-up take of hands laid on a table, with the table where the real hands rest, to test touching things against.
import { hitBody } from "../src/hit-body";
import type { Body } from "../src/body";
import type { Joints } from "../src/skeleton";
import type { Script } from "../src/synthetic";
import type { Synth } from "../src/synthetic";
import type { Truth } from "../src/synth-truth";
import { normalize, v } from "../src/vec";
import type { Vec3 } from "../src/vec";
import type { WorldObject } from "../src/world-objects";
import type { SeenObject } from "../src/objects";
import { projection } from "../src/place-root";
import { SETUPS } from "../src/setups";

const dir = (x: number, y: number, z: number): Vec3 => normalize(v(x, y, z));

/** How far the hands are lifted off the table at `t` seconds: 0 on it, 1 lifted. */
export const liftedAt = (t: number): number => {
  const ease = (k: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, k)))) / 2;
  if (t < 1) {
    return 1;
  }
  if (t < 3.5) {
    return 1 - ease((t - 1) / 0.5);
  }
  if (t < 4.5) {
    return ease((t - 3.5) / 0.5);
  }
  return 1 - ease((t - 4.5) / 0.5);
};

export const TABLE_SCRIPT: Script = {
  name: "Hands on a table",
  setup: "phone-stand",
  seconds: 6,
  notes:
    "Standing at a table, laying both hands flat on it, lifting them, and laying them down again.",
  at: (t) => {
    const lifted = liftedAt(t);
    const arm = (sign: number) => ({
      upper: dir(sign * 0.1, -0.75, 0.66),
      fore: dir(0, -0.2 + 0.5 * lifted, 1),
      hand: dir(0, -0.05 + 0.4 * lifted, 1),
    });
    const [left, right] = [arm(1), arm(-1)];
    return {
      dirs: {
        leftUpperArm: left.upper,
        leftForearm: left.fore,
        leftHand: left.hand,
        rightUpperArm: right.upper,
        rightForearm: right.fore,
        rightHand: right.hand,
      },
    };
  },
};

/** A body's joints as plain points. */
export const jointsOf = (body: Body): Joints =>
  Object.fromEntries(Object.entries(body.joints).map(([name, joint]) => [name, joint.p])) as Joints;

const HANDS = ["leftHand", "rightHand"];

/** The table: its top where the real hands' skin lies when resting, wide and deep enough to hold them. */
export const tableFor = (synth: Synth): WorldObject => {
  const resting = synth.truth.filter((_truth, i) => liftedAt(i / 30) === 0);
  const hands = resting.flatMap((truth: Truth) =>
    hitBody(truth.joints, truth.root, synth.proportions).filter((each) =>
      HANDS.includes(each.name),
    ),
  );
  const top = Math.min(...hands.map((hand) => Math.min(hand.from.y, hand.to.y) - hand.radius));
  const depth = hands.reduce((sum, hand) => sum + hand.to.z, 0) / hands.length;
  const root = resting[0]?.root ?? v(0, 0, 0);
  return {
    kind: "box",
    name: "table",
    center: v(root.x, top - 0.05, depth),
    half: v(0.6, 0.05, 0.3),
  };
};

/** The table as an object detector would box it in the take's image: from its top down to the floor. */
export const seenTable = (synth: Synth, table: WorldObject): SeenObject => {
  const { focalX, aspect } = projection(synth.take.camera, SETUPS[synth.take.setup]);
  const first = synth.truth[0];
  const floor = first
    ? first.root.y + Math.min(first.joints.leftAnkle.y, first.joints.rightAnkle.y)
    : -1;
  const half = table.kind === "box" ? table.half : v(table.radius, table.radius, table.radius);
  const corners: Vec3[] = [];
  for (const sideways of [-1, 1]) {
    for (const height of [floor, table.center.y + half.y]) {
      corners.push(v(table.center.x + sideways * half.x, height, table.center.z - half.z));
      corners.push(v(table.center.x + sideways * half.x, height, table.center.z + half.z));
    }
  }
  const image = corners.map((point) => ({
    x: 0.5 + (focalX * point.x) / -point.z,
    y: 0.5 - (focalX * point.y) / -point.z / aspect,
  }));
  const [left, top] = [
    Math.min(...image.map((point) => point.x)),
    Math.min(...image.map((point) => point.y)),
  ];
  const box = {
    x: left,
    y: top,
    width: Math.max(...image.map((point) => point.x)) - left,
    height: Math.max(...image.map((point) => point.y)) - top,
  };
  return { name: "dining table", score: 0.8, box };
};
