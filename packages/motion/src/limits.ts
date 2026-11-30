// What a body can do: each joint kept within how far a person's joint can turn. A tracker that misjudges depth can
// bend a knee forward, put an arm behind the back that was in front, or fold an elbow through itself; these are pulled
// back to the nearest pose a body can take. The ranges are generous (a flexible adult's, not an average one's), so a
// pose that was seen right is left alone, and each limit turns the bones below it with it, so a limb keeps its shape.
//
// Each limit works on the bones' directions, in the frame of the body part it hangs from: the pelvis for the thighs,
// the chest for the arms and the neck, the bone above for the rest.
import type { Directions } from "./bone-directions";
import type { BoneName } from "./skeleton";
import { add, axisAngle, cross, dot, length, normalize, rotate, scale, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

const DEG = Math.PI / 180;

/** A frame of a body part: its side (toward the person's left), up, and forward. */
interface Basis {
  readonly side: Vec3;
  readonly up: Vec3;
  readonly forward: Vec3;
}

/** A frame from a line across the body and the way up the torso, squared up. */
const basisOf = (across: Vec3, torsoUp: Vec3): Basis => {
  const side = normalize(across, v(1, 0, 0));
  const upward = normalize(sub(torsoUp, scale(side, dot(torsoUp, side))), v(0, 1, 0));
  return { side, up: upward, forward: cross(side, upward) };
};

const toLocal = (basis: Basis, vec: Vec3): Vec3 =>
  v(dot(vec, basis.side), dot(vec, basis.up), dot(vec, basis.forward));

const fromLocal = (basis: Basis, vec: Vec3): Vec3 =>
  add(add(scale(basis.side, vec.x), scale(basis.up, vec.y)), scale(basis.forward, vec.z));

/** The turn that takes one direction to another, the shortest way. */
const turnFrom = (from: Vec3, to: Vec3): Quat => {
  const axis = cross(from, to);
  const angle = Math.acos(Math.max(-1, Math.min(1, dot(from, to))));
  return length(axis) < 1e-9 ? { x: 0, y: 0, z: 0, w: 1 } : axisAngle(axis, angle);
};

/** The bones each bone carries with it, below it in its limb. */
const BELOW: Partial<Record<BoneName, readonly BoneName[]>> = {
  leftUpperArm: ["leftForearm", "leftHand"],
  leftForearm: ["leftHand"],
  rightUpperArm: ["rightForearm", "rightHand"],
  rightForearm: ["rightHand"],
  leftThigh: ["leftShin", "leftFoot"],
  leftShin: ["leftFoot"],
  rightThigh: ["rightShin", "rightFoot"],
  rightShin: ["rightFoot"],
};

/** Turns a bone, and the bones below it with it. */
const turnBone = (dirs: Directions, bone: BoneName, turn: Quat): void => {
  for (const each of [bone, ...(BELOW[bone] ?? [])]) {
    dirs[each] = { ...dirs[each], dir: normalize(rotate(turn, dirs[each].dir)) };
  }
};

/** Points a bone `to`, the bones below it turning with it. */
const pointBone = (dirs: Directions, bone: BoneName, to: Vec3): void => {
  turnBone(dirs, bone, turnFrom(dirs[bone].dir, normalize(to)));
};

/** How far a swing may go about the frame's side axis and about its forward axis, each way, in radians. */
interface SwingRange {
  /** About the side axis: [toward the front, toward the back], as seen from a bone at rest along `rest`. */
  readonly sideAxis: readonly [number, number];
  /** About the forward axis: [toward the person's right, toward their left]. */
  readonly forwardAxis: readonly [number, number];
}

/**
 * How far a swing may go each way it is turning. Which way a swing about an axis moves the bone depends on where it
 * rests, so the ranges are matched to the signs of the swing from the rest direction.
 */
const reachOf = (swing: Vec3, frame: { rest: Vec3; range: SwingRange }) => {
  const [front, back] = frame.range.sideAxis;
  const [rightward, leftward] = frame.range.forwardAxis;
  const sideMovesBack = dot(cross(v(1, 0, 0), frame.rest), v(0, 0, 1)) < 0;
  const forwardMovesLeft = dot(cross(v(0, 0, 1), frame.rest), v(1, 0, 0)) > 0;
  const positiveX = sideMovesBack ? back : front;
  const negativeX = sideMovesBack ? front : back;
  const positiveZ = forwardMovesLeft ? leftward : rightward;
  const negativeZ = forwardMovesLeft ? rightward : leftward;
  return {
    limitX: swing.x >= 0 ? positiveX : negativeX,
    limitZ: swing.z >= 0 ? positiveZ : negativeZ,
  };
};

/**
 * A direction kept within an elliptical cone of swings from a rest direction, in a body part's frame: the swing (the
 * rotation vector from rest) is shrunk until it lies inside the ellipse its four ranges make.
 */
const limitSwing = (
  dir: Vec3,
  frame: { basis: Basis; rest: Vec3; range: SwingRange },
): Vec3 => {
  const local = normalize(toLocal(frame.basis, dir));
  const axis = cross(frame.rest, local);
  const angle = Math.atan2(length(axis), dot(frame.rest, local));
  if (angle < 1e-6) {
    return dir;
  }
  const swing = scale(normalize(axis), angle);
  const { limitX, limitZ } = reachOf(swing, frame);
  const reach = (swing.x / limitX) ** 2 + (swing.z / limitZ) ** 2;
  if (reach <= 1) {
    return dir;
  }
  const kept = scale(swing, 1 / Math.sqrt(reach));
  return fromLocal(frame.basis, rotate(axisAngle(kept, length(kept)), frame.rest));
};

/** A child bone kept within `[least, most]` of bend from its parent, turned in the plane the two make. */
const limitBend = (parent: Vec3, child: Vec3, range: readonly [number, number]): Vec3 => {
  const bend = Math.acos(Math.max(-1, Math.min(1, dot(normalize(parent), normalize(child)))));
  const kept = Math.min(range[1], Math.max(range[0], bend));
  if (kept === bend) {
    return child;
  }
  const axis = cross(parent, child);
  return length(axis) < 1e-9 ? child : rotate(axisAngle(axis, kept), normalize(parent));
};

/**
 * A knee bends only backward. Its hinge, square to the thigh and the shin, may turn with the thigh by up to `TWIST`
 * from the line across the hips; a knee seen bending the other way (the tracker's depth flipped) is bent back the way
 * a knee goes, and one turned too far is turned back within reach.
 */
const KNEE_TWIST = 60 * DEG;

const limitKnee = (thigh: Vec3, shin: Vec3, hipsLeft: Vec3): Vec3 => {
  const along = normalize(thigh);
  const hinge = cross(along, normalize(shin));
  const across = sub(hipsLeft, scale(along, dot(hipsLeft, along)));
  if (length(hinge) < Math.sin(8 * DEG) || length(across) < 0.2) {
    return shin;
  }
  const off = Math.acos(Math.max(-1, Math.min(1, dot(normalize(hinge), normalize(across)))));
  if (off <= KNEE_TWIST) {
    return shin;
  }
  const way = Math.sign(dot(cross(hinge, across), along)) || 1;
  const turn = off >= Math.PI - KNEE_TWIST ? Math.PI : way * (off - KNEE_TWIST);
  return rotate(axisAngle(along, turn), shin);
};

/** An arm may reach behind the chest's plane by at most this much. */
const BEHIND = 60 * DEG;

const limitShoulder = (arm: Vec3, chest: Basis): Vec3 => {
  const dir = normalize(arm);
  const back = -dot(dir, chest.forward);
  if (back <= Math.sin(BEHIND)) {
    return arm;
  }
  const inPlane = normalize(sub(dir, scale(chest.forward, dot(dir, chest.forward))), chest.up);
  return add(scale(inPlane, Math.cos(BEHIND)), scale(chest.forward, -Math.sin(BEHIND)));
};

/** The hip's reach: flexion and extension, then adduction and abduction, for a thigh hanging straight down at rest. */
const HIP: SwingRange = { sideAxis: [140 * DEG, 35 * DEG], forwardAxis: [40 * DEG, 75 * DEG] };

/** The neck's: bowing and tipping back, then leaning to each side. */
const NECK: SwingRange = { sideAxis: [70 * DEG, 70 * DEG], forwardAxis: [50 * DEG, 50 * DEG] };

/** How far each joint bends from straight: elbows and knees fold, wrists turn, feet sit square-ish to the shin. */
const BENDS = {
  elbow: [0, 155 * DEG],
  knee: [0, 160 * DEG],
  wrist: [0, 110 * DEG],
  ankle: [35 * DEG, 160 * DEG],
} as const;

/** The lines across the hips and the shoulders, toward the person's left. */
interface Lines {
  readonly hipsLeft: Vec3;
  readonly shouldersLeft: Vec3;
}

const limitLeg = (dirs: Directions, side: "left" | "right", pelvis: Basis): void => {
  // Mirrored for the right leg, whose abduction is toward its right.
  const range: SwingRange =
    side === "left"
      ? HIP
      : { sideAxis: HIP.sideAxis, forwardAxis: [HIP.forwardAxis[1], HIP.forwardAxis[0]] };
  const thigh = `${side}Thigh` as const;
  const shin = `${side}Shin` as const;
  const foot = `${side}Foot` as const;
  pointBone(dirs, thigh, limitSwing(dirs[thigh].dir, { basis: pelvis, rest: v(0, -1, 0), range }));
  pointBone(dirs, shin, limitKnee(dirs[thigh].dir, dirs[shin].dir, pelvis.side));
  pointBone(dirs, shin, limitBend(dirs[thigh].dir, dirs[shin].dir, BENDS.knee));
  pointBone(dirs, foot, limitBend(dirs[shin].dir, dirs[foot].dir, BENDS.ankle));
};

const limitArm = (dirs: Directions, side: "left" | "right", chest: Basis): void => {
  const upper = `${side}UpperArm` as const;
  const fore = `${side}Forearm` as const;
  const hand = `${side}Hand` as const;
  pointBone(dirs, upper, limitShoulder(dirs[upper].dir, chest));
  pointBone(dirs, fore, limitBend(dirs[upper].dir, dirs[fore].dir, BENDS.elbow));
  pointBone(dirs, hand, limitBend(dirs[fore].dir, dirs[hand].dir, BENDS.wrist));
};

/** Every joint kept within its reach; the directions are changed in place. */
export const limitDirections = (dirs: Directions, lines: Lines): void => {
  const torsoUp = dirs.hips.dir;
  const pelvis = basisOf(lines.hipsLeft, torsoUp);
  const chest = basisOf(lines.shouldersLeft, torsoUp);
  dirs.neck = {
    ...dirs.neck,
    dir: limitSwing(dirs.neck.dir, { basis: chest, rest: v(0, 1, 0), range: NECK }),
  };
  for (const side of ["left", "right"] as const) {
    limitLeg(dirs, side, pelvis);
    limitArm(dirs, side, chest);
  }
};
