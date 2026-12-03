import { expect, test } from "bun:test";
import { P } from "@canvas-ir/motion";
import type { Frame, Landmark, SeenObject } from "@canvas-ir/motion";
import { keepObjects, objectAt } from "../src/motion/object-filter";

/** An object of this kind, its box a tenth of the image square with its corner at `at`. */
const object = (name: string, at: { x: number; y: number }): SeenObject => ({
  name,
  score: 0.8,
  box: { ...at, width: 0.1, height: 0.1 },
});

/** A frame whose only seen points are the wrists, at these places of the image. */
const frameWithWrists = (
  left: { x: number; y: number },
  right: { x: number; y: number },
): Frame => {
  const image: Landmark[] = Array.from({ length: 33 }, () => ({
    x: 0.5,
    y: 0.5,
    z: 0,
    visibility: 0,
  }));
  image[P.leftWrist] = { ...left, z: 0, visibility: 1 };
  image[P.rightWrist] = { ...right, z: 0, visibility: 1 };
  return { t: 0, pose: { image, world: image }, hands: [] };
};

const cup = object("cup", { x: 0.2, y: 0.2 });

const ball = object("sports ball", { x: 0.7, y: 0.7 });

const frame = frameWithWrists({ x: 0.22, y: 0.24 }, { x: 0.5, y: 0.9 });

test("objects: only those near the hands are kept when asked", () => {
  expect(keepObjects([cup, ball], frame, { ignored: [], nearHands: false })).toEqual([cup, ball]);
  expect(keepObjects([cup, ball], frame, { ignored: [], nearHands: true })).toEqual([cup]);
});

test("objects: one clicked away stays away where it was, but not elsewhere or of another kind", () => {
  const ignored = [objectAt([cup, ball], { x: 0.25, y: 0.25 })].filter((each) => !!each);
  expect(ignored).toEqual([cup]);
  const moved = object("cup", { x: 0.21, y: 0.21 });
  const across = object("cup", { x: 0.6, y: 0.2 });
  const other = object("bottle", { x: 0.2, y: 0.2 });
  expect(keepObjects([moved, across, other], frame, { ignored, nearHands: false })).toEqual([
    across,
    other,
  ]);
});
