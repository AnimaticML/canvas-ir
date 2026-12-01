// Two cameras on one person, frame by frame. Once the pair is calibrated (rig-calibrator.ts), each frame of camera A
// gets its world landmarks from both views: where each point's two rays meet, around the middle of the hips, in A's
// axes as the tracker gives them, and its hands turned to how both cameras see them (two-view-hands.ts). A point only
// one camera sees keeps the tracker's own guess.
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import type { Frame } from "./take";
import { meet, meetLines, raysOf } from "./triangulate";
import type { Line, Pinhole } from "./triangulate";
import { handsFromAll } from "./two-view-hands";
import { atLengths } from "./two-view-lengths";
import { bestSides } from "./two-view-sides";
import { matchesOf } from "./two-view-match";
import type { CameraRig, Pairing, View } from "./two-view-match";
import { mid } from "./vec";
import type { Vec3 } from "./vec";
import { levelTurn, turnedLandmark } from "./level";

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

/** Each body point where the rays of every camera that sees it pass nearest, in this camera's frame; at the limbs'
 * lengths once they are known. With the peers, their left and right put right. */
const meetAll = (frame: Frame, pinhole: Pinhole, peers: readonly Peer[]) => {
  const first = peers[0];
  if (!frame.pose || !first) {
    return null;
  }
  const own = { image: frame.pose.image, world: frame.pose.world, pinhole };
  const sided = peers.map((peer) => ({ ...peer, other: bestSides(own, peer.other, peer.rig) }));
  const lines = linesByPoint(own, sided);
  const met = new Map(
    [...lines].flatMap(([index, rays]) => {
      const point = meetLines(rays);
      return point ? [[index, point] as const] : [];
    }),
  );
  const lengths = first.rig.lengths;
  return { points: lengths ? atLengths(met, lines, lengths) : met, sided };
};

/** This camera: its pinhole, and which way is up in its frame when its motion sensor says (level.ts). */
export interface OwnCamera {
  readonly pinhole: Pinhole;
  readonly up?: Vec3 | undefined;
}

/**
 * This camera's frame with its body from every calibrated camera that sees it, where the hips are seen by two; else as
 * it was. Each point is where its rays pass nearest (meetLines), turned level as the tracker's own points are; its
 * hands too, from every camera (two-view-hands.ts).
 */
export const triangulateMany = (frame: Frame, camera: OwnCamera, peers: readonly Peer[]): Frame => {
  const { pinhole } = camera;
  const all = meetAll(frame, pinhole, peers);
  if (!all || !frame.pose) {
    return frame;
  }
  const { points, sided } = all;
  const [left, right] = [points.get(P.leftHip), points.get(P.rightHip)];
  if (!left || !right) {
    return frame;
  }
  const hips = mid(left, right);
  const turn = levelTurn(camera.up);
  const placed = frame.pose.world.map((point: Landmark, index) => {
    const at = points.get(index);
    const about = at && { ...point, x: at.x - hips.x, y: at.y - hips.y, z: at.z - hips.z };
    return about ? turnedLandmark(about, turn) : point;
  });
  const hands = handsFromAll(frame, points, { pinhole, peers: sided });
  return { ...frame, pose: { image: frame.pose.image, world: placed }, hands };
};

/** A's frame with its body from both views, where the hips are seen by both; else as it was. */
export const triangulateFrame = (rig: CameraRig, frame: Frame, pairing: Pairing): Frame =>
  triangulateMany(frame, { pinhole: pairing.pinhole }, [{ rig, other: pairing.other }]);
