// The Goldberg machine as designed, in its own frame: x along the table away
// from the target, y up, z across, in meters. `machineSource` saves it as a
// World file and `buildMachine` builds it in a room.
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Body } from "@canvas-ir/world-example/body";

type Point = { readonly x: number; readonly y: number; readonly z: number };

type Turn = Point & { readonly w: number };

export type PartKind = "box" | "ball" | "post" | "gate";

export interface MachinePart {
  readonly id: string;
  readonly kind: PartKind;
  readonly position: Point;
  readonly rotation?: Turn;
  /** A box's or the gate's edges. */
  readonly extent?: Point;
  /** A ball's radius. */
  readonly radius?: number;
  /** A post's height and thickness. */
  readonly height?: number;
  readonly diameter?: number;
  readonly color: string;
  readonly body?: Body;
}

export interface MachineDesign {
  readonly parts: readonly MachinePart[];
  /** The ball that must reach the target, at the frame's origin. */
  readonly ball: string;
}

const COLORS = { wood: "#d6a56b", rail: "#8b5e34", metal: "#64748b" };

const PALETTE = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#0891b2"];

/** A tilt about z by `pitch`, then a turn on the table by `yaw`; nothing when both are 0. */
function turn(pitch: number, yaw = 0): { rotation?: Turn } {
  if (pitch === 0 && yaw === 0) {
    return {};
  }
  const turned = Quaternion.RotationYawPitchRoll(yaw, 0, 0).multiply(
    Quaternion.RotationAxis(new Vector3(0, 0, 1), pitch),
  );
  return { rotation: { x: turned.x, y: turned.y, z: turned.z, w: turned.w } };
}

function fixed(friction: number, restitution: number, extent: Point): Body {
  return { mass: 0, friction, restitution, collider: { shape: "box", extent } };
}

type BoxPart = Omit<MachinePart, "kind" | "extent"> & { readonly extent: Point };

function box(part: BoxPart): MachinePart {
  return { kind: "box", ...part };
}

type Height = { readonly along: number; readonly y: number };

/** A ramp board from one point to another, with rails along both sides. */
function ramp(name: string, from: Height, to: Height): MachinePart[] {
  const width = 0.56;
  const thick = 0.06;
  const length = Math.hypot(to.along - from.along, to.y - from.y);
  const tilt = turn(Math.atan2(to.y - from.y, to.along - from.along));
  const mid = { x: (from.along + to.along) / 2, y: (from.y + to.y) / 2 - thick / 2, z: 0 };
  const board = { x: length, y: thick, z: width };
  const rail = { x: length, y: 0.14, z: 0.04 };
  const rails = [-1, 1].map((side) =>
    box({
      id: `${name}/rail${String(side)}`,
      position: { ...mid, y: mid.y + 0.06, z: side * (width / 2 + 0.02) },
      extent: rail,
      ...tilt,
      color: COLORS.rail,
      body: fixed(0.2, 0.1, rail),
    }),
  );
  const top = box({
    id: name,
    position: mid,
    extent: board,
    ...tilt,
    color: COLORS.wood,
    body: fixed(0.4, 0.1, board),
  });
  return [top, ...rails];
}

function post(id: string, at: Height, across: number): MachinePart {
  const position = { x: at.along, y: at.y / 2, z: across };
  return { id, kind: "post", position, height: at.y, diameter: 0.07, color: COLORS.metal };
}

/** Even steps along a curve on the table, each facing along it. */
function dominoPath(foot: number) {
  const path = (t: number) => ({
    along: foot - 0.6 - t * 3.0,
    across: 0.8 * Math.sin(t * Math.PI) ** 2,
  });
  const steps = [path(0)];
  for (let t = 0; t <= 1; t += 0.001) {
    const at = path(t);
    const last = steps[steps.length - 1] ?? at;
    if (Math.hypot(at.along - last.along, at.across - last.across) >= 0.27) {
      steps.push(at);
    }
  }
  return steps.map((step, i) => {
    const before = steps[Math.max(0, i - 1)] ?? step;
    const after = steps[Math.min(steps.length - 1, i + 1)] ?? step;
    const yaw = Math.atan2(after.across - before.across, -(after.along - before.along));
    return { ...step, yaw };
  });
}

function dominoes(foot: number): MachinePart[] {
  const extent = { x: 0.08, y: 0.62, z: 0.36 };
  const body: Body = {
    mass: 0.25,
    friction: 0.6,
    restitution: 0.15,
    collider: { shape: "box", extent },
  };
  return dominoPath(foot).map(({ along, across, yaw }, i) =>
    box({
      id: `domino${String(i)}`,
      position: { x: along, y: extent.y / 2 + 0.002, z: across },
      extent,
      ...turn(0, yaw),
      color: PALETTE[i % PALETTE.length] ?? COLORS.wood,
      body,
    }),
  );
}

interface Ball {
  readonly id: string;
  readonly position: Point;
  readonly radius: number;
  readonly mass: number;
  readonly friction: number;
  readonly color: string;
}

function ball({ id, position, radius, mass, friction, color }: Ball): MachinePart {
  const body: Body = { mass, friction, restitution: 0.15, collider: { shape: "sphere", radius } };
  return { id, kind: "ball", position, radius, color, body };
}

const TOP = { along: 9.0, y: 2.3 };

const KNEE = { along: 7.4, y: 1.25 };

const FOOT = { along: 5.0, y: 0.0 };

/** The tower: two ramps on posts, a wall behind the first ball, the ball, and the gate in front of it. */
function tower(): { before: MachinePart[]; after: MachinePart[] } {
  const wall = { x: 0.06, y: 0.5, z: 0.6 };
  const gate = { x: 0.04, y: 0.4, z: 0.6 };
  const before = [
    ...ramp("ramp1", { along: TOP.along + 0.3, y: TOP.y + 0.2 }, KNEE),
    ...ramp("ramp2", KNEE, { along: FOOT.along, y: FOOT.y + 0.03 }),
    ...[-0.32, 0.32].flatMap((across, i) => [
      post(`post${String(i)}a`, { along: TOP.along + 0.25, y: TOP.y + 0.1 }, across),
      post(`post${String(i)}b`, { along: KNEE.along, y: KNEE.y - 0.03 }, across),
    ]),
    box({
      id: "wall",
      position: { x: TOP.along + 0.33, y: TOP.y + 0.4, z: 0 },
      extent: wall,
      color: COLORS.rail,
      body: fixed(0.2, 0.2, wall),
    }),
  ];
  const gatePart: MachinePart = {
    id: "gate",
    kind: "gate",
    position: { x: TOP.along - 0.25, y: TOP.y + 0.08, z: 0 },
    extent: gate,
    color: COLORS.metal,
    body: fixed(0.2, 0.2, gate),
  };
  return { before, after: [gatePart] };
}

/**
 * The machine as designed: a ball behind a gate at the top of a tower rolls
 * down two ramps, knocks over a curving line of dominoes, and the last one
 * pushes a second ball onto the target.
 */
export function machineDesign(): MachineDesign {
  const line = dominoes(FOOT.along);
  const end = line[line.length - 1]?.position ?? { x: 0, y: 0, z: 0 };
  // A low curb along the dominoes' outer side keeps the first ball on the table.
  const [curbFrom, curbTo] = [FOOT.along - 0.2, end.x + 0.2];
  const curb = { x: curbFrom - curbTo, y: 0.22, z: 0.06 };
  const { before, after } = tower();
  const parts: MachinePart[] = [
    ...before,
    box({
      id: "curb",
      position: { x: (curbFrom + curbTo) / 2, y: 0.11, z: -0.5 },
      extent: curb,
      color: COLORS.rail,
      body: fixed(0.5, 0.05, curb),
    }),
    ball({
      id: "ball",
      position: { x: TOP.along + 0.05, y: TOP.y + 0.24, z: 0 },
      ...{ radius: 0.18, mass: 1.2, friction: 0.5, color: "#e11d48" },
    }),
    ...line,
    ball({
      id: "ball2",
      position: { x: end.x - 0.42, y: 0.2 + 0.002, z: end.z },
      ...{ radius: 0.2, mass: 0.5, friction: 0.4, color: "#f59e0b" },
    }),
    ...after,
  ];
  return { parts, ball: "ball2" };
}
