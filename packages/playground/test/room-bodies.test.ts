import { expect, test } from "bun:test";
import { SCRIPTS, angleBetween, solveTake, synthesize, turnBody } from "@canvas-ir/motion";
import { RoomBodies } from "../src/motion/room-bodies";

test("room bodies: a body sent from one camera is lined up with the other's and drawn as one", () => {
  const script = SCRIPTS.find((each) => each.name === "Wave");
  if (!script) {
    throw new Error("no Wave script");
  }
  const body = solveTake(synthesize(script).take).find(
    (each) => each.seen && each.joints.leftHip.source === "seen",
  );
  if (!body) {
    throw new Error("no body seen");
  }
  const here = new RoomBodies(() => undefined);
  const there = new RoomBodies((data) => here.receive("there", data));
  // The other camera stands 0.6 rad round from this one, so it sees the same body turned.
  // This camera has a body of its own when the other's arrives, and lines it up against it.
  expect(here.fuse(body)).toBe(body);
  there.share(turnBody(body, 0.6));
  const fused = here.fuse(body);
  expect(here.status).toEqual({ incoming: 1, aligned: 1 });
  expect(
    angleBetween(fused?.bones.leftForearm ?? body.bones.hips, body.bones.leftForearm),
  ).toBeLessThan(0.01);
  expect(
    angleBetween(fused?.rotations.rightThigh ?? body.bones.hips, body.rotations.rightThigh),
  ).toBeLessThan(0.01);
  // Anything else a peer sends is not a body.
  expect(here.receive("there", { kind: "record", at: 1 })).toBe(false);
  here.keep([]);
  expect(here.status.incoming).toBe(0);
});
