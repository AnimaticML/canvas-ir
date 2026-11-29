// Each bone's direction in one frame: seen, held a moment after it went out of sight, or eased to where the setup says
// it most likely is; and the joints laid out from those directions at the person's proportions.
import type { JointSource } from "./body";
import { REST } from "./bone-frames";
import { H, P } from "./landmarks";
import type { PoseName } from "./landmarks";
import { BONES, boneLength } from "./skeleton";
import type { BoneName, JointName, Joints, Proportions } from "./skeleton";
import type { Setup } from "./setups";
import { toBody } from "./solve-hands";
import type { Matched } from "./solve-hands";
import type { HandObservation } from "./take";
import { add, lerp, mid, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";
import { nth } from "./nth";

export interface Direction {
  readonly dir: Vec3;
  readonly source: JointSource;
  readonly confidence: number;
}

export type Directions = Record<BoneName, Direction>;

/** What one frame shows of the body: its points in body space, when it was seen at all, and how visible each is. */
export interface Sight {
  readonly t: number;
  readonly world: readonly Vec3[] | null;
  /** How visible landmark `i` is, 0 to 1. */
  seenAt(i: number): number;
}

/** What the solver remembers between frames: each bone's last direction and the last lines across the body. */
export interface Memory {
  readonly setup: Setup;
  readonly visible: number;
  readonly hold: number;
  readonly last: Map<BoneName, { dir: Vec3; t: number; seen: boolean }>;
  readonly across: { hipsAcross?: Vec3; shouldersAcross?: Vec3 };
}

/** A landmark's point; the frame must have been seen. */
export const pointAt = (sight: Sight, i: number): Vec3 => nth(sight.world ?? [], i);

/** The point of one landmark, or the middle of two. */
export const pointOf = (sight: Sight, indices: readonly number[]): Vec3 => {
  const [first, second] = [nth(indices, 0), indices[1]];
  return second === undefined
    ? pointAt(sight, first)
    : mid(pointAt(sight, first), pointAt(sight, second));
};

/** How surely all of some landmarks were seen: the least visible of them. */
export const seenAll = (sight: Sight, indices: readonly number[]): number =>
  Math.min(...indices.map((i) => sight.seenAt(i)));

const SEATED: Partial<Record<BoneName, Vec3>> = {
  leftThigh: normalize(v(0, -0.15, 1)),
  rightThigh: normalize(v(0, -0.15, 1)),
};

/** Where each bone most likely points while it isn't seen: arms hanging, legs standing (seated, see `SEATED`). */
const LIKELY: Partial<Record<BoneName, Vec3>> = {
  leftUpperArm: normalize(v(0.15, -1, 0.05)),
  rightUpperArm: normalize(v(-0.15, -1, 0.05)),
  leftForearm: normalize(v(0, -1, 0.25)),
  rightForearm: normalize(v(0, -1, 0.25)),
  leftHand: normalize(v(0, -1, 0.15)),
  rightHand: normalize(v(0, -1, 0.15)),
  leftThigh: v(0, -1, 0),
  rightThigh: v(0, -1, 0),
  leftShin: v(0, -1, 0),
  rightShin: v(0, -1, 0),
  leftFoot: normalize(v(0, -0.3, 1)),
  rightFoot: normalize(v(0, -0.3, 1)),
};

const likelyDirection = (bone: BoneName, setup: Setup): Vec3 | undefined =>
  (setup.stance === "seated" ? SEATED[bone] : undefined) ?? LIKELY[bone];

/** A bone as one frame shows it: from where to where it runs, and how surely that was seen. */
export interface Look {
  readonly bone: BoneName;
  readonly from: () => Vec3;
  readonly to: () => Vec3;
  readonly confidence: number;
}

const seenDirection = (memory: Memory, t: number, look: Look): Direction => {
  const prev = memory.last.get(look.bone);
  const dir = normalize(sub(look.to(), look.from()), prev?.dir ?? v(0, 1, 0));
  memory.last.set(look.bone, { dir, t, seen: true });
  return { dir, source: "seen", confidence: look.confidence };
};

/** Held a moment where it was, then eased toward the likely direction over about a second, so it doesn't snap. */
const unseenDirection = (memory: Memory, t: number, bone: BoneName): Direction => {
  const prev = memory.last.get(bone);
  const likely =
    likelyDirection(bone, memory.setup) ??
    prev?.dir ??
    normalize(sub(REST[BONES[bone][1]], REST[BONES[bone][0]]));
  if (!prev) {
    return { dir: likely, source: "assumed", confidence: 0 };
  }
  const since = t - prev.t;
  if (since <= memory.hold) {
    return { dir: prev.dir, source: "held", confidence: 0.5 * (1 - since / memory.hold) };
  }
  const k = Math.min(1, (since - memory.hold) / 1000);
  const dir = normalize(lerp(prev.dir, likely, k * 0.15), likely);
  memory.last.set(bone, { dir, t: prev.t, seen: false });
  return { dir, source: k >= 1 ? "assumed" : "held", confidence: 0 };
};

/** A bone's direction this frame: seen, held, or eased to where it likely is. */
const observeBone = (memory: Memory, sight: Sight, look: Look): Direction =>
  sight.world && look.confidence >= memory.visible
    ? seenDirection(memory, sight.t, look)
    : unseenDirection(memory, sight.t, look.bone);

/** A bone from one landmark (or the middle of two) to another. */
const between = (
  sight: Sight,
  bone: BoneName,
  ends: readonly [readonly number[], readonly number[]],
): Look => ({
  bone,
  from: () => pointOf(sight, ends[0]),
  to: () => pointOf(sight, ends[1]),
  confidence: seenAll(sight, [...ends[0], ...ends[1]]),
});

type Side = "left" | "right";

type PartOf<N> = N extends `left${infer Part}` ? Part : never;

type SidePart = PartOf<PoseName>;

/** A landmark of one side, by the rest of its name. */
export const sided = (side: Side, part: SidePart): number => P[`${side}${part}`];

/** A line across the body, from the left landmark to the right one, kept from the last frame it was seen in. */
export const acrossLine = (
  memory: Memory,
  sight: Sight,
  line: { key: "hipsAcross" | "shouldersAcross"; part: SidePart; fallback: Vec3 },
): Vec3 => {
  const [left, right] = [sided("left", line.part), sided("right", line.part)];
  if (sight.world && seenAll(sight, [left, right]) >= memory.visible) {
    return (memory.across[line.key] = normalize(
      sub(pointAt(sight, left), pointAt(sight, right)),
      line.fallback,
    ));
  }
  return memory.across[line.key] ?? line.fallback;
};

/** The lines across the hips and the shoulders, which place the hip and shoulder joints. */
export interface Across {
  readonly hipsLeft: Vec3;
  readonly shouldersLeft: Vec3;
}

/** Forward kinematics: the joints from the bones' directions at the person's proportions. */
export const forwardJoints = (
  dirs: Directions,
  proportions: Proportions,
  across: Across,
): Joints => {
  const j = {} as Record<JointName, Vec3>;
  const place = (bone: BoneName, from: JointName, to: JointName) => {
    j[to] = add(j[from], scale(dirs[bone].dir, boneLength(proportions, bone)));
  };
  j.hips = v(0, 0, 0);
  place("hips", "hips", "spine");
  place("spine", "spine", "chest");
  place("chest", "chest", "neck");
  place("neck", "neck", "head");
  for (const side of ["left", "right"] as const) {
    const sign = side === "left" ? 1 : -1;
    j[`${side}Shoulder`] = add(
      j.neck,
      scale(across.shouldersLeft, (sign * proportions.shoulderWidth) / 2),
    );
    place(`${side}UpperArm`, `${side}Shoulder`, `${side}Elbow`);
    place(`${side}Forearm`, `${side}Elbow`, `${side}Wrist`);
    place(`${side}Hand`, `${side}Wrist`, `${side}HandTip`);
    j[`${side}Hip`] = add(j.hips, scale(across.hipsLeft, (sign * proportions.hipWidth) / 2));
    place(`${side}Thigh`, `${side}Hip`, `${side}Knee`);
    place(`${side}Shin`, `${side}Knee`, `${side}Ankle`);
    place(`${side}Foot`, `${side}Ankle`, `${side}Toe`);
  }
  return j;
};

/** Each limb's bones on one side: the landmarks at each end, the middle of two where there are two. */
const SIDE_BONES: readonly [
  "UpperArm" | "Forearm" | "Hand" | "Thigh" | "Shin" | "Foot",
  readonly SidePart[],
  readonly SidePart[],
][] = [
  ["UpperArm", ["Shoulder"], ["Elbow"]],
  ["Forearm", ["Elbow"], ["Wrist"]],
  ["Hand", ["Wrist"], ["Index", "Pinky"]],
  ["Thigh", ["Hip"], ["Knee"]],
  ["Shin", ["Knee"], ["Ankle"]],
  ["Foot", ["Ankle"], ["FootIndex"]],
];

/** Both sides' landmark of a part, left first. */
export const pair = (part: SidePart): number[] => [sided("left", part), sided("right", part)];

/** The hand's own points say where it points far better than the body's few hand landmarks. */
const handLook = (bone: BoneName, hand: HandObservation): Look => {
  const points = hand.world.map(toBody);
  return {
    bone,
    from: () => nth(points, H.wrist),
    to: () => nth(points, H.middleMcp),
    confidence: hand.score,
  };
};

/** Each bone's direction this frame, the spine and chest following the hips. */
export const directions = (memory: Memory, sight: Sight, hands: Matched): Directions => {
  const dirs = {} as Record<BoneName, Direction>;
  const look = (seen: Look) => {
    dirs[seen.bone] = observeBone(memory, sight, seen);
  };
  look(between(sight, "hips", [pair("Hip"), pair("Shoulder")]));
  dirs.spine = dirs.hips;
  dirs.chest = dirs.hips;
  look(between(sight, "neck", [pair("Shoulder"), pair("Ear")]));
  for (const side of ["left", "right"] as const) {
    for (const [part, from, to] of SIDE_BONES) {
      const bone: BoneName = `${side}${part}`;
      const hand = part === "Hand" ? hands[side] : undefined;
      const ends = [
        from.map((name) => sided(side, name)),
        to.map((name) => sided(side, name)),
      ] as const;
      look(hand ? handLook(bone, hand) : between(sight, bone, ends));
    }
  }
  return dirs;
};
