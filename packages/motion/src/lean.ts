// Balance. A person standing still keeps their centre of mass over their feet, a little ahead of the ankles; the
// tracker, poor in depth, often leans the torso toward the camera or away from it further than that. Where the centre
// of a body standing still (balance.ts) is more than a few centimeters from that place over the feet on the floor, the
// upper body is turned about the hips, by at most 15°, to bring it back. A body moving is left as it is.
import type { Across, Directions } from "./bone-directions";
import { forwardJoints } from "./bone-directions";
import { centerOfMass } from "./balance";
import type { BoneName, Joints, Proportions } from "./skeleton";
import { add, axisAngle, cross, distance, length, lerp, normalize, rotate, scale, v } from "./vec";
import type { Vec3 } from "./vec";

/** The bones turned with the upper body: everything above the hips joint. */
const UPPER: readonly BoneName[] = [
  "hips",
  "spine",
  "chest",
  "neck",
  ...(["left", "right"] as const).flatMap((side) =>
    (["UpperArm", "Forearm", "Hand"] as const).map((part) => `${side}${part}` as const),
  ),
];

/** The most the upper body is turned, in radians. */
const MOST = (15 * Math.PI) / 180;

/** The centre of mass moving faster than this, in meters a second, isn't standing still, and may well be falling. */
const STILL = 0.4;

/** The share of the body's mass above the hips, and how high its centre is over them as a share of the torso. */
const UPPER_SHARE = 0.68;

type Side = "left" | "right";

interface Leaning {
  readonly dirs: Directions;
  readonly proportions: Proportions;
  readonly across: Across;
}

/** The upper body turned by `angle` about the hips, toward `back` along the floor. */
const turned = (body: Leaning, back: Vec3, angle: number): Joints => {
  const turn = axisAngle(normalize(cross(v(0, 1, 0), back)), angle);
  for (const bone of UPPER) {
    body.dirs[bone] = { ...body.dirs[bone], dir: rotate(turn, body.dirs[bone].dir) };
  }
  const across = { ...body.across, shouldersLeft: rotate(turn, body.across.shouldersLeft) };
  return forwardJoints(body.dirs, body.proportions, across);
};

/** A foot within this of the lower one, in meters, stands on the floor too. */
const BOTH = 0.04;

/** The feet standing on the floor: the lower one, and the other when it is about as low. */
const onFloor = (joints: Joints): Side[] => {
  const lowest = Math.min(joints.leftAnkle.y, joints.rightAnkle.y);
  return (["left", "right"] as const).filter((side) => joints[`${side}Ankle`].y < lowest + BOTH);
};

/** Where a standing body's centre of mass is over each foot: this share of the way from the ankle to the toe. */
const OVER = 0.2;

/** How far from there, along the floor, the centre of mass may wander freely, in meters. */
const FREE = 0.04;

/** How far the centre of mass is past `FREE` from where it stands over the planted feet, and the way back. */
const fromFeet = (joints: Joints, planted: readonly Side[]): { distance: number; back: Vec3 } => {
  const middles = planted.map((side) => lerp(joints[`${side}Ankle`], joints[`${side}Toe`], OVER));
  const middle = scale(
    middles.reduce((sum, each) => add(sum, each), v(0, 0, 0)),
    1 / middles.length,
  );
  const center = centerOfMass(joints);
  const back = v(middle.x - center.x, 0, middle.z - center.z);
  return { distance: length(back) - FREE, back: normalize(back, v(0, 0, 0)) };
};

export class Lean {
  private last: { t: number; center: Vec3 } | null = null;

  /** The joints, the upper body turned over the planted feet when the body at `root` stands still at `t` (ms). */
  next(at: { t: number; root: Vec3 }, body: Leaning, joints: Joints): Joints {
    const planted = onFloor(joints);
    const center = add(at.root, centerOfMass(joints));
    const last = this.last;
    this.last = { t: at.t, center };
    const speed =
      last && at.t > last.t ? distance(center, last.center) / ((at.t - last.t) / 1000) : Infinity;
    if (!planted.length || speed > STILL) {
      return joints;
    }
    let out = joints;
    let left = MOST;
    for (let i = 0; i < 2 && left > 0; i++) {
      const off = fromFeet(out, planted);
      if (off.distance <= 0) {
        break;
      }
      const angle = Math.min(left, off.distance / (UPPER_SHARE * 0.6 * body.proportions.torso));
      out = turned(body, off.back, angle);
      left -= angle;
    }
    return out;
  }

  reset(): void {
    this.last = null;
  }
}
