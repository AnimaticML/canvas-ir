// How much of the body got its depth from more than one camera: where triangulating met a point (two-view.ts), the
// frame's world landmark is a new one; where it didn't, it is the tracker's own, as it was. Shown so the person can
// see, while recording and replayed, which parts the cameras both see and which are one camera's guess.
import { P } from "./landmarks";
import type { Frame } from "./take";

/** The body's parts, by the landmarks that place them. */
export const DEPTH_PARTS = {
  head: [P.nose, P.leftEar, P.rightEar],
  arms: [P.leftShoulder, P.rightShoulder, P.leftElbow, P.rightElbow, P.leftWrist, P.rightWrist],
  legs: [P.leftHip, P.rightHip, P.leftKnee, P.rightKnee, P.leftAnkle, P.rightAnkle],
  feet: [P.leftHeel, P.rightHeel, P.leftFootIndex, P.rightFootIndex],
} as const;

export type DepthPart = keyof typeof DEPTH_PARTS;

const PARTS = Object.keys(DEPTH_PARTS) as DepthPart[];

/** The share of each part's points met by more than one camera in a frame, 0 to 1; all 0 without a body. */
export const metShare = (raw: Frame, met: Frame): Record<DepthPart, number> => {
  const [before, after] = [raw.pose?.world, met.pose?.world];
  const share = (part: DepthPart): number => {
    const indices = DEPTH_PARTS[part];
    const changed = indices.filter((index) => before && after && after[index] !== before[index]);
    return changed.length / indices.length;
  };
  return Object.fromEntries(PARTS.map((part) => [part, share(part)])) as Record<DepthPart, number>;
};

/** The same over a take: each part's share, over the frames with a body. */
export const metCoverage = (
  raw: readonly Frame[],
  met: readonly Frame[],
): Record<DepthPart, number> => {
  const shares = raw.flatMap((frame, i) => {
    const other = met[i];
    return frame.pose && other ? [metShare(frame, other)] : [];
  });
  const mean = (part: DepthPart): number =>
    shares.reduce((sum, share) => sum + share[part], 0) / Math.max(1, shares.length);
  return Object.fromEntries(PARTS.map((part) => [part, mean(part)])) as Record<DepthPart, number>;
};
