// The worker rig-worker.ts calibrates in: it takes the kept moments and the options, and answers with the rig.
import { CameraRigCalibrator } from "@canvas-ir/motion";
import type { CalibrateAnswer, CalibrateRequest } from "./rig-worker";

self.addEventListener("message", (event: MessageEvent<CalibrateRequest>) => {
  const { id, moments, options } = event.data;
  const answer: CalibrateAnswer = { id, rig: CameraRigCalibrator.from(moments).calibrate(options) };
  self.postMessage(answer);
});
