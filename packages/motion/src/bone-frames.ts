// The bones' orientations from where the joints are: each bone's y axis along it, its x axis its hinge or its side.
import { restPose } from "./skeleton";
import type { BoneName, Joints } from "./skeleton";
import { add, cross, dot, frame, length, normalize, scale, sub, v } from "./vec";
import type { Quat, Vec3 } from "./vec";

/** The rest pose, whose bone frames the rotations are measured from. */
export const REST = restPose();

/**
 * The bones' frames from where the joints are, each twisted by a hint: the line across the hips or the shoulders for
 * the torso, the hinge of the elbow or the knee for the limbs (the line across the shoulders or hips when the limb is
 * straight and the hinge can't be seen), and the line across the knuckles for the forearm and hand.
 */
export interface FrameHints {
  /** The line from the right ear to the left. */
  readonly headLeft?: Vec3;
  /** Each hand's line across the knuckles, from the little finger's to the index's. */
  readonly palmAcross?: { readonly left?: Vec3; readonly right?: Vec3 };
  /** Limbs whose lower part wasn't seen, so their bend says nothing about their twist. */
  readonly unbent?: ReadonlySet<"leftArm" | "rightArm" | "leftLeg" | "rightLeg">;
}

type Side = "left" | "right";

/** Under about 20° of bend the hinge is mostly noise: lean on the fallback. */
const hinge = (vecA: Vec3, vecB: Vec3, fallback: Vec3): Vec3 => {
  const h = cross(normalize(vecA), normalize(vecB));
  const w = Math.min(1, length(h) / Math.sin((20 * Math.PI) / 180));
  return normalize(add(scale(fallback, 1 - w), scale(normalize(h, fallback), w)), fallback);
};

/** The lines across the body and the way it faces, which twist the torso and stand in for hinges that can't be seen. */
interface Torso {
  readonly hipsLeft: Vec3;
  readonly shouldersLeft: Vec3;
  readonly forward: Vec3;
}

/**
 * A straight arm's twist shows only in its hand: the elbow's axis is square to the forearm and the knuckles' line.
 * With no hand seen, it bends as an elbow would: around the axis square to it and to the way the chest faces.
 */
const straightArm = (
  side: Side,
  limb: { upper: Vec3; fore: Vec3; palm: Vec3 | undefined },
  forward: Vec3,
) => {
  const byPalm = limb.palm ? cross(normalize(limb.fore), limb.palm) : null;
  if (byPalm && length(byPalm) > 0.3) {
    return normalize(byPalm);
  }
  return normalize(
    cross(normalize(limb.upper), forward),
    side === "left" ? v(0, -1, 0) : v(0, 1, 0),
  );
};

const armFrames = (j: Joints, side: Side, look: { hints: FrameHints; torso: Torso }) => {
  const upper = sub(j[`${side}Elbow`], j[`${side}Shoulder`]);
  const fore = sub(j[`${side}Wrist`], j[`${side}Elbow`]);
  const hand = sub(j[`${side}HandTip`], j[`${side}Wrist`]);
  const palm = look.hints.palmAcross?.[side];
  const straight = straightArm(side, { upper, fore, palm }, look.torso.forward);
  const h = look.hints.unbent?.has(`${side}Arm`) ? straight : hinge(upper, fore, straight);
  // The palm's line across the knuckles, or as the forearm would be with no twist.
  const across = palm ?? normalize(cross(h, normalize(fore)), v(0, 0, 1));
  return { upper: frame(upper, h), fore: frame(fore, across), hand: frame(hand, across) };
};

const legFrames = (j: Joints, side: Side, look: { hints: FrameHints; torso: Torso }) => {
  const { hipsLeft } = look.torso;
  const thigh = sub(j[`${side}Knee`], j[`${side}Hip`]);
  const shin = sub(j[`${side}Ankle`], j[`${side}Knee`]);
  const foot = sub(j[`${side}Toe`], j[`${side}Ankle`]);
  // A knee bends only one way: one that seems bent the other (a straight leg measured a little past straight) is straight.
  const bent = cross(normalize(thigh), normalize(shin));
  const straight = look.hints.unbent?.has(`${side}Leg`) || dot(bent, hipsLeft) < 0;
  const h = straight ? hipsLeft : hinge(thigh, shin, hipsLeft);
  return { thigh: frame(thigh, h), shin: frame(shin, h), foot: frame(foot, h) };
};

export const boneFrames = (j: Joints, hints: FrameHints = {}): Record<BoneName, Quat> => {
  const hipsLeft = normalize(sub(j.leftHip, j.rightHip), v(1, 0, 0));
  const shouldersLeft = normalize(sub(j.leftShoulder, j.rightShoulder), hipsLeft);
  const torsoUp = normalize(sub(j.neck, j.hips));
  const forward = normalize(cross(shouldersLeft, torsoUp), v(0, 0, 1));
  const look = { hints, torso: { hipsLeft, shouldersLeft, forward } };
  const [armL, armR] = [armFrames(j, "left", look), armFrames(j, "right", look)];
  const [legL, legR] = [legFrames(j, "left", look), legFrames(j, "right", look)];
  return {
    hips: frame(sub(j.spine, j.hips), hipsLeft),
    spine: frame(sub(j.chest, j.spine), normalize(add(hipsLeft, shouldersLeft), hipsLeft)),
    chest: frame(sub(j.neck, j.chest), shouldersLeft),
    neck: frame(sub(j.head, j.neck), hints.headLeft ?? shouldersLeft),
    leftUpperArm: armL.upper,
    leftForearm: armL.fore,
    leftHand: armL.hand,
    rightUpperArm: armR.upper,
    rightForearm: armR.fore,
    rightHand: armR.hand,
    leftThigh: legL.thigh,
    leftShin: legL.shin,
    leftFoot: legL.foot,
    rightThigh: legR.thigh,
    rightShin: legR.shin,
    rightFoot: legR.foot,
  };
};

/** The rest pose's frames. */
export const REST_FRAMES = boneFrames(REST);
