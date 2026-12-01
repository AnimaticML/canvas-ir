// Two cameras on one person, frame by frame. Once the pair is calibrated (rig-calibrator.ts), each frame of camera A
// gets its world landmarks from both views: where each point's two rays meet, around the middle of the hips, in A's
// axes as the tracker gives them, and its hands turned to how both cameras see them (two-view-hands.ts). A point only
// one camera sees keeps the tracker's own guess.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Frame } from "./take";
import { meet } from "./triangulate";
import { handsFromBoth } from "./two-view-hands";
import { atLengths } from "./two-view-lengths";
import { bestSides } from "./two-view-sides";
import { matchesOf } from "./two-view-match";
import type { CameraRig, Pairing } from "./two-view-match";
import { mid } from "./vec";

/** A's frame with its body from both views, where the hips are seen by both; else as it was. */
export const triangulateFrame = (rig: CameraRig, frame: Frame, pairing: Pairing): Frame => {
  if (!frame.pose) {
    return frame;
  }
  const { image, world } = frame.pose;
  const own = { image, world, pinhole: pairing.pinhole };
  const sided = { ...pairing, other: bestSides(own, pairing.other, rig) };
  const matches = matchesOf(own, sided.other, rig.focal);
  const met = meet(matches, rig.pair);
  const points = rig.lengths ? atLengths(met, { matches, pair: rig.pair }, rig.lengths) : met;
  const left = points.get(P.leftHip);
  const right = points.get(P.rightHip);
  if (!left || !right) {
    return frame;
  }
  const hips = mid(left, right);
  const both = world.map((point: Landmark, index) => {
    const at = points.get(index);
    return at ? { ...point, x: at.x - hips.x, y: at.y - hips.y, z: at.z - hips.z } : point;
  });
  return {
    ...frame,
    pose: { image, world: both },
    hands: handsFromBoth(rig, frame, sided),
  };
};
