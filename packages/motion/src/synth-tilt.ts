// A scripted take seen by a camera tilted on its stand: the world turned about the camera as it sees it, and the take's
// camera saying which way is up in its frame, as a phone's motion sensor would (level.ts). The trackers' world points
// stay upright, as MediaPipe's do whichever way the camera leans; only the image is tilted.
import type { Posed } from "./synth-truth";
import type { Joints } from "./skeleton";
import type { CameraInfo, Frame } from "./take";
import { levelLandmarks } from "./level";
import { IDENTITY, axisAngle, conjugate, rotate, v } from "./vec";
import type { Vec3 } from "./vec";

/** A camera tilted down `degrees` (up, for less than 0): how it sees a pose, and its camera as the take keeps it. */
export const tiltOf = (degrees: number) => {
  const turn = degrees === 0 ? IDENTITY : axisAngle(v(1, 0, 0), (degrees * Math.PI) / 180);
  const upward = rotate(turn, v(0, 1, 0));
  const turned = (points: readonly Vec3[]) => points.map((point) => rotate(turn, point));
  return {
    camera: (level: CameraInfo): CameraInfo =>
      degrees === 0 ? level : { ...level, up: v(upward.x, -upward.y, -upward.z) },
    seen: (pose: Posed): Posed => {
      if (degrees === 0) {
        return pose;
      }
      const joints = Object.fromEntries(
        Object.entries(pose.joints).map(([name, point]) => [name, rotate(turn, point)]),
      ) as Joints;
      const hands = { left: turned(pose.hands.left), right: turned(pose.hands.right) };
      return { joints, hands, root: rotate(turn, pose.root) };
    },
    /** A frame seen so, with its world points turned back upright. */
    upright: (frame: Omit<Frame, "t">): Omit<Frame, "t"> => {
      if (degrees === 0) {
        return frame;
      }
      const back = conjugate(turn);
      const pose = frame.pose && { ...frame.pose, world: levelLandmarks(frame.pose.world, back) };
      const hands = frame.hands.map((hand) => ({
        ...hand,
        world: levelLandmarks(hand.world, back),
      }));
      return pose ? { ...frame, pose, hands } : { ...frame, hands };
    },
  };
};
