import { expect, test } from "bun:test";
import { personTake, peopleOf } from "../src/people-take";
import { solvePeople } from "../src/solve-people";
import { loadTake, saveTake } from "../src/take-save";
import { matchPeople } from "../src/two-view-people";
import { twoViewTake } from "../src/two-view-take";
import type { Body } from "../src/body";
import type { Frame } from "../src/take";
import { distance, v } from "../src/vec";
import type { Vec3 } from "../src/vec";
import { agreedIn } from "../src/agree";
import { crowdTake, firstSwapped } from "./crowd-take";

const idsAt = (frames: readonly Frame[], i: number): number[] =>
  (frames[i]?.people ?? []).map((person) => person.id);

const noseAt = (frame: Frame | undefined): number => frame?.pose?.image[0]?.x ?? Number.NaN;

test("people in a take: everyone else in view is saved with the take, and loaded back", () => {
  const { take } = crowdTake();
  const back = loadTake(saveTake(take));
  expect(peopleOf(back)).toEqual([0, 1]);
  expect(idsAt(back.other?.frames ?? [], 10)).toEqual([0, 1, 2]);
  const alone = personTake(back, 1);
  expect(alone.other).toBeUndefined();
  expect(noseAt(alone.frames[10])).toBeCloseTo(
    noseAt({ t: 0, hands: [], ...take.frames[10]?.people?.[1] }),
    4,
  );
});

test("people in a take: each is matched with whoever they are in the other camera, by where their rays meet", () => {
  const { take } = crowdTake();
  const found = twoViewTake(take, { height: 1.72 });
  if (!found) {
    throw new Error("not calibrated");
  }
  const matched = matchPeople(take, found);
  expect(matched.get(0)?.get("b")).toBe(1);
  expect(matched.get(1)?.get("b")).toBe(0);
});

/** How far the hips were solved from where they stood, on average, in meters. */
const meanOff = (bodies: readonly Body[], truth: readonly Vec3[]): number => {
  const off = bodies.flatMap((body, i) => {
    const real = truth[i];
    // The truth is in camera A's frame (y down, z ahead); the root in body space (y up, z toward the camera).
    return body.root && real ? [distance(body.root, v(real.x, -real.y, -real.z))] : [];
  });
  return off.reduce((sum, each) => sum + each, 0) / Math.max(1, off.length);
};

test("people in a take: each is solved where they stood, with depth from both cameras", () => {
  const { take, truth } = crowdTake();
  const offBy = (twoView: boolean) => {
    // Feet not held: the scripted squat and joust slide their feet, as no one does.
    const bodies = solvePeople(take, { height: 1.72, twoView, lockFeet: false });
    return [0, 1].map((id) => meanOff(bodies.get(id) ?? [], truth[id] ?? []));
  };
  expect(Math.max(...offBy(true))).toBeLessThan(0.05);
  expect(Math.min(...offBy(false))).toBeGreaterThan(0.3);
});

test("people in a take: the cameras calibrate on one person when the other camera saw someone else first", () => {
  const { take, truth } = crowdTake();
  const swapped = firstSwapped(take);
  expect(agreedIn(take.frames, take.other?.frames ?? [])).toBe("main");
  expect(agreedIn(swapped.frames, swapped.other?.frames ?? [])).toBe(0);
  const bodies = solvePeople(swapped, { height: 1.72, lockFeet: false });
  const off = [0, 1].map((id) => meanOff(bodies.get(id) ?? [], truth[id] ?? []));
  expect(Math.max(...off)).toBeLessThan(0.05);
});
