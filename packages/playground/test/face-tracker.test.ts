import { expect, test } from "bun:test";
import { P } from "@canvas-ir/motion";
import { faceNote } from "../src/motion/face-note";
import { FaceTracker } from "../src/motion/face-tracker";

test("face tracking clears its current status on body loss and can reacquire", () => {
  const point = { x: 0.5, y: 0.3, z: 0, visibility: 1 };
  const image = Array.from({ length: 33 }, () => point);
  image[P.leftEar] = { ...point, x: 0.35 };
  image[P.rightEar] = { ...point, x: 0.65 };
  const pose = { image, world: [] };
  const canvas = {
    width: 640,
    height: 480,
    getContext: () => null,
  } as unknown as HTMLCanvasElement;
  const tracker = new FaceTracker(
    {
      detectForVideo: () => ({
        faceLandmarks: [[point]],
        faceBlendshapes: [
          {
            headIndex: 0,
            headName: "",
            categories: [{ categoryName: "jawOpen", score: 1, index: 0, displayName: "" }],
          },
        ],
        facialTransformationMatrixes: [],
      }),
      close() {},
    },
    canvas,
  );
  expect(tracker.see(canvas, pose, 0)).toBeDefined();
  expect(tracker.status).toBe("tracking");
  expect(tracker.see(canvas, undefined, 30)).toBeUndefined();
  expect(tracker.status).toBe("no body");
  expect(tracker.size).toBe(0);
  expect(faceNote(tracker.status, tracker.size, undefined)).toContain("waiting for the head");
  expect(tracker.see(canvas, pose, 60)).toBeDefined();
  expect(tracker.status).toBe("tracking");
});
