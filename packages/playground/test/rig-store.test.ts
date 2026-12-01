import { expect, test } from "bun:test";
import type { CameraRig } from "@canvas-ir/motion";
import { cameraName, saveRig, savedRig } from "../src/motion/rig-store";

/** A page's storage, for the test. */
const kept = new Map<string, string>();

Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  },
});

const RIG: CameraRig = {
  pair: {
    rotation: [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    translation: { x: -1.5, y: 0, z: 0.4 },
  },
  baseline: 1.55,
  inliers: 0.9,
  focal: { a: 1, b: 1.1 },
  stretch: 0.03,
};

test("a calibration with another camera is kept for the room, and forgotten", () => {
  saveRig("studio", "camera-ab12", RIG);
  expect(savedRig("studio", "camera-ab12")).toEqual(RIG);
  expect(savedRig("kitchen", "camera-ab12")).toBeNull();
  saveRig("studio", "camera-ab12", null);
  expect(savedRig("studio", "camera-ab12")).toBeNull();
});

test("what isn't a calibration is not read as one, and the camera keeps its name", () => {
  kept.set("canvasIrRig/studio/camera-x", '{"pair":{"rotation":[[1,0]]}}');
  expect(savedRig("studio", "camera-x")).toBeNull();
  kept.set("canvasIrRig/studio/camera-y", "{not json");
  expect(savedRig("studio", "camera-y")).toBeNull();
  expect(cameraName()).toBe(cameraName());
});
