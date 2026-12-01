// Two cameras on one person, frame by frame. Once the pair is calibrated (rig-calibrator.ts), each frame of camera A
// gets its world landmarks from both views: where each point's two rays meet, around the middle of the hips, in A's
// axes as the tracker gives them, and its hands turned to how both cameras see them (two-view-hands.ts). A point only
// one camera sees keeps the tracker's own guess.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Frame } from "./take";
import { meet, meetLines, raysOf } from "./triangulate";
import type { Line, Pinhole } from "./triangulate";
import { handsFromBoth } from "./two-view-hands";
import { atLengths } from "./two-view-lengths";
import { bestSides } from "./two-view-sides";
import { matchesOf } from "./two-view-match";
import type { CameraRig, Pairing, View } from "./two-view-match";
import { mid } from "./vec";

/** Another camera, calibrated with this one, and its view of the moment. */
export interface Peer {
  readonly rig: CameraRig;
  readonly other: View;
}

/** Adds a peer's rays to each point's, where its rays and this camera's meet near enough. */
const addLines = (lines: Map<number, Line[]>, own: View, peer: Peer): void => {
  const matches = matchesOf(own, peer.other, peer.rig.focal);
  for (const index of meet(matches, peer.rig.pair).keys()) {
    const match = matches.get(index);
    if (match) {
      const [fromHere, fromThere] = raysOf(match, peer.rig.pair);
      lines.set(index, [...(lines.get(index) ?? [fromHere]), fromThere]);
    }
  }
};

/** Each point's rays from this camera and every peer that sees it. */
const linesByPoint = (own: View, peers: readonly Peer[]): Map<number, Line[]> => {
  const lines = new Map<number, Line[]>();
  for (const peer of peers) {
    addLines(lines, own, peer);
  }
  return lines;
};

/**
 * This camera's frame with its body from every calibrated camera that sees it, where the hips are seen by two; else as
 * it was. Each point is where its rays pass nearest (meetLines); its hands come from the first peer.
 */
export const triangulateMany = (frame: Frame, pinhole: Pinhole, peers: readonly Peer[]): Frame => {
  const first = peers[0];
  if (!frame.pose || !first) {
    return frame;
  }
  const { image, world } = frame.pose;
  const own = { image, world, pinhole };
  const sided = peers.map((peer) => ({ ...peer, other: bestSides(own, peer.other, peer.rig) }));
  const lines = linesByPoint(own, sided);
  const met = new Map(
    [...lines].flatMap(([index, rays]) => {
      const point = meetLines(rays);
      return point ? [[index, point] as const] : [];
    }),
  );
  const lengths = first.rig.lengths;
  const points = lengths ? atLengths(met, lines, lengths) : met;
  const [left, right] = [points.get(P.leftHip), points.get(P.rightHip)];
  if (!left || !right) {
    return frame;
  }
  const hips = mid(left, right);
  const placed = world.map((point: Landmark, index) => {
    const at = points.get(index);
    return at ? { ...point, x: at.x - hips.x, y: at.y - hips.y, z: at.z - hips.z } : point;
  });
  const hands = handsFromBoth(first.rig, frame, { pinhole, other: sided[0]?.other ?? first.other });
  return { ...frame, pose: { image, world: placed }, hands };
};

/** A's frame with its body from both views, where the hips are seen by both; else as it was. */
export const triangulateFrame = (rig: CameraRig, frame: Frame, pairing: Pairing): Frame =>
  triangulateMany(frame, pairing.pinhole, [{ rig, other: pairing.other }]);
