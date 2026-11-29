import { expect, test } from "bun:test";
import { fuseBodies, headingOf, turnBody, ViewAlignment } from "../src/fuse";
import { SCRIPTS } from "../src/scripts";
import { solveTake } from "../src/solve";
import { synthesize } from "../src/synthetic";
import { angleBetween, distance } from "../src/vec";
import type { Body } from "../src/body";
import type { JointName } from "../src/skeleton";

const bodies = (): Body[] => {
  const script = SCRIPTS.find((each) => each.name === "Wave");
  if (!script) {
    throw new Error("no Wave script");
  }
  return solveTake(synthesize(script).take).filter((body) => headingOf(body) !== null);
};

/** The body as a camera that sees none of its left arm would give it. */
const blindLeftArm = (body: Body): Body => {
  const joints = { ...body.joints };
  for (const name of ["leftElbow", "leftWrist", "leftHandTip"] as JointName[]) {
    joints[name] = { ...joints[name], source: "assumed", confidence: 0.1 };
  }
  return { ...body, joints };
};

test("fuse: a second camera's body, turned back by the learned turn, faces as the first", () => {
  const alignment = new ViewAlignment();
  const seen = bodies();
  for (const body of seen) {
    alignment.update(body, turnBody(body, 0.8));
  }
  const yaw = alignment.yaw ?? Number.NaN;
  const body = seen[0] as Body;
  const back = turnBody(turnBody(body, 0.8), yaw);
  expect(Math.abs(yaw + 0.8)).toBeLessThan(1e-6);
  expect(distance(back.joints.leftWrist.p, body.joints.leftWrist.p)).toBeLessThan(1e-6);
  expect(angleBetween(back.bones.leftForearm, body.bones.leftForearm)).toBeLessThan(1e-6);
});

test("fuse: no turn is known before both cameras see the shoulders", () => {
  const alignment = new ViewAlignment();
  expect(alignment.yaw).toBeNull();
  const body = bodies()[0] as Body;
  const hidden = {
    ...body,
    joints: {
      ...body.joints,
      leftShoulder: { ...body.joints.leftShoulder, source: "held" as const },
    },
  };
  alignment.update(hidden, body);
  expect(alignment.yaw).toBeNull();
});

test("fuse: a bone one camera can't see is taken from the camera that sees it", () => {
  const body = bodies()[5] as Body;
  // Here the left arm is lost and drawn wrong; the other camera sees it as it is.
  const wrong = { ...blindLeftArm(body), bones: { ...body.bones, leftForearm: body.bones.hips } };
  const fused = fuseBodies(wrong, [body]);
  expect(angleBetween(fused.bones.leftForearm, body.bones.leftForearm)).toBeLessThan(0.05);
  expect(fused.joints.leftWrist.source).toBe("seen");
  // Seen by both, a bone is the blend of both: the same where they agree.
  expect(angleBetween(fused.bones.rightForearm, body.bones.rightForearm)).toBeLessThan(1e-6);
});
