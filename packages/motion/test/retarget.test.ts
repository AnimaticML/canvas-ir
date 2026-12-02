import { expect, test } from "bun:test";
import {
  BONE_NAMES,
  BONE_PARENT,
  BONES,
  Retarget,
  SCRIPTS,
  conjugate,
  normalize,
  proportionsFor,
  qmul,
  restPose,
  rotate,
  solveTake,
  sub,
  synthesize,
} from "../src";
import type { JointName, Quat, Rig, RigMap, Vec3 } from "../src";
import { nth, present } from "../src/nth";
import { axisAngle, dot, v } from "../src/vec";
import { faceSeen } from "./synth-face";

/** A turn every which way, different for each `i`. */
const odd = (i: number): Quat => {
  const axis = normalize({ x: Math.sin(i), y: Math.cos(i * 1.7), z: Math.sin(i * 2.3) });
  const half = (i * 0.9) % Math.PI;
  return {
    x: axis.x * Math.sin(half),
    y: axis.y * Math.sin(half),
    z: axis.z * Math.sin(half),
    w: Math.cos(half),
  };
};

const TIPS = [
  ["head", "neck"],
  ["leftHandTip", "leftHand"],
  ["rightHandTip", "rightHand"],
  ["leftToe", "leftFoot"],
  ["rightToe", "rightFoot"],
] as const;

/** Which rig node each joint is: the bone starting there, or the tip node hanging there. */
const jointsOf = (bones: readonly Rig["bones"][number][]): RigMap["joints"] => {
  const joints: RigMap["joints"] = {};
  for (const bone of BONE_NAMES) {
    joints[BONES[bone][0]] ??= bone;
  }
  for (const node of bones) {
    if (node.name.startsWith("tip:")) {
      joints[node.name.slice(4) as JointName] = node.name;
    }
  }
  return joints;
};

/** A rig shaped like the body at rest but twice as big, its nodes turned every which way: retargeting mustn't care. */
const makeRig = (facing = 1): { rig: Rig; map: RigMap } => {
  const rest = restPose(proportionsFor(1.6));
  // Facing -1, the rig stands turned round at rest, facing -z, as a glTF does once Babylon has loaded it.
  const at = (joint: JointName): Vec3 => ({
    x: rest[joint].x * 2 * facing,
    y: rest[joint].y * 2 + 3,
    z: rest[joint].z * 2 * facing,
  });
  const bones: Rig["bones"][number][] = BONE_NAMES.map((bone, i) => ({
    name: bone,
    parent: BONE_PARENT[bone],
    rest: { p: at(BONES[bone][0]), q: odd(i + 1) },
  }));
  // Tips: the ends no bone starts from, hanging from the bone that ends there.
  for (const [tip, bone] of TIPS) {
    bones.push({
      name: `tip:${tip}`,
      parent: bone,
      rest: { p: at(tip), q: odd(bones.length + 1) },
    });
  }
  return {
    rig: { bones },
    map: {
      bones: Object.fromEntries(BONE_NAMES.map((bone) => [bone, bone])),
      joints: jointsOf(bones),
    },
  };
};

/** Where each rig node ends up when posed with the given local rotations. */
const forward = (rig: Rig, local: Map<string, Quat>) => {
  const world = new Map<string, { p: Vec3; q: Quat }>();
  const rest = new Map(rig.bones.map((bone) => [bone.name, bone.rest]));
  for (const bone of rig.bones) {
    const quat = present(local.get(bone.name));
    const parent = bone.parent ? present(world.get(bone.parent)) : null;
    if (!parent) {
      world.set(bone.name, { p: bone.rest.p, q: quat });
    } else {
      const projected = present(rest.get(present(bone.parent)));
      const offset = rotate(conjugate(projected.q), sub(bone.rest.p, projected.p));
      const vec = rotate(parent.q, offset);
      world.set(bone.name, {
        p: { x: parent.p.x + vec.x, y: parent.p.y + vec.y, z: parent.p.z + vec.z },
        q: qmul(parent.q, quat),
      });
    }
  }
  return world;
};

test("retargeting: a posed rig points every bone the way the body's bone points", () => {
  const { rig, map } = makeRig();
  const retarget = new Retarget(rig, map);
  const { take } = synthesize(present(SCRIPTS.find((script) => script.name === "Joust")));
  const bodies = solveTake(take, { filter: false });
  const node = (j: JointName) => map.joints[j] as string;
  for (const body of [
    nth(bodies, 5),
    nth(bodies, Math.floor(bodies.length / 2)),
    present(bodies.at(-5)),
  ]) {
    const world = forward(rig, retarget.pose(body));
    for (const bone of BONE_NAMES) {
      const [jointA, jointC] = BONES[bone];
      const want = normalize(sub(body.joints[jointC].p, body.joints[jointA].p));
      const got = normalize(
        sub(present(world.get(node(jointC))).p, present(world.get(node(jointA))).p),
      );
      const deg =
        (Math.acos(Math.min(1, want.x * got.x + want.y * got.y + want.z * got.z)) * 180) / Math.PI;
      expect([bone, deg < 2]).toEqual([bone, true]);
    }
  }
});

test("retargeting: the rig's size is measured in its own units", () => {
  const { rig, map } = makeRig();
  const proportions = proportionsFor(1.6);
  expect(new Retarget(rig, map).size).toBeCloseTo(
    2 * (proportions.torso + proportions.thigh + proportions.shin),
    1,
  );
});

test("retargeting: the head turns as the face does, whichever way the rig faces at rest", () => {
  const turned = axisAngle(v(0, 1, 0), 0.5);
  const { take } = synthesize(present(SCRIPTS.find((script) => script.name === "Wave")));
  const frames = take.frames.map((frame) => ({ ...frame, face: faceSeen(turned) }));
  const body = nth(solveTake({ ...take, frames }, { filter: false }), 30);
  for (const facing of [1, -1]) {
    const made = makeRig(facing);
    const { map } = made;
    const head = map.joints.head as string;
    const headAt = present(made.rig.bones.find((bone) => bone.name === head)).rest.p;
    // A node in front of the face at rest.
    const nose = {
      name: "nose",
      parent: head,
      rest: { p: { ...headAt, z: headAt.z + 0.2 * facing }, q: odd(40) },
    };
    const rig = { bones: [...made.rig.bones, nose] };
    const world = forward(rig, new Retarget(rig, map).pose(body));
    const ahead = normalize(sub(present(world.get("nose")).p, present(world.get(head)).p));
    const want = rotate(turned, v(0, 0, 1));
    expect(Math.acos(Math.min(1, dot(ahead, want)))).toBeLessThan(0.03);
  }
});
