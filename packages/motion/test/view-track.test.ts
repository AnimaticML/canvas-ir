import { expect, test } from "bun:test";
import type { View } from "../src/two-view-match";
import { ViewTrack } from "../src/view-track";

const viewAt = (x: number): View => ({
  pinhole: { focalX: 1, aspect: 1 },
  image: [{ x, y: 0, z: 0 }],
  world: [{ x, y: 0, z: 0 }],
});

test("a moment past the latest view carries it on the way it was going, up to a limit", () => {
  const track = new ViewTrack();
  for (let t = 0; t <= 300; t += 30) {
    track.add(t, viewAt(t / 1000));
  }
  expect(track.ahead(150, 100)?.image[0]?.x).toBeCloseTo(0.15, 9);
  expect(track.ahead(400, 150)?.image[0]?.x).toBeCloseTo(0.4, 9);
  expect(track.ahead(500, 150)).toBeNull();
});
