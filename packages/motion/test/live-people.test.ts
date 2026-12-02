import { expect, test } from "bun:test";
import { LivePeople } from "../src/live-people";
import { projection } from "../src/place-root";
import { SETUPS } from "../src/setups";
import type { Frame } from "../src/take";
import type { Pinhole } from "../src/triangulate";
import { calibrationOf, twoViewTake } from "../src/two-view-take";
import type { View } from "../src/two-view-match";
import { crowdTake } from "./crowd-take";

const viewsOf = (frame: Frame | undefined, pinhole: Pinhole): Map<number, View> =>
  new Map(
    (frame?.people ?? []).flatMap((person) =>
      person.pose ? [[person.id, { ...person.pose, pinhole }] as const] : [],
    ),
  );

test("live people: each is matched with whoever they are in the other camera within a few frames", () => {
  const { take } = crowdTake();
  const found = twoViewTake(take, { height: 1.72 });
  const peer = found && calibrationOf(found)[0];
  if (!peer) {
    throw new Error("not calibrated");
  }
  const own = projection(take.camera, SETUPS[take.setup]);
  const live = new LivePeople();
  const matched = take.frames.slice(0, 10).map((frame, i) => {
    const theirs = viewsOf(take.other?.frames[i], peer.pinhole);
    return live.match(viewsOf(frame, own), theirs, peer.rig);
  });
  expect(matched[2]?.size).toBe(0);
  expect([...(matched[9] ?? new Map()).entries()].sort()).toEqual([
    [0, 1],
    [1, 0],
  ]);
});
