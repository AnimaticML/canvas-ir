import { expect, test } from "bun:test";
import { toBvh, zxyOf } from "../src/bvh";
import { clipOf, clipPose } from "../src/clip";
import { FINGER_SEGMENTS } from "../src/clip-fingers";
import { nth } from "../src/nth";
import type { Clip } from "../src/clip";
import { toGltf } from "../src/gltf";
import { SCRIPTS } from "../src/scripts";
import { BONES, BONE_NAMES } from "../src/skeleton";
import { solveTake } from "../src/solve";
import { synthesize } from "../src/synthetic";
import type { Body } from "../src/body";
import { angleBetween, axisAngle, dot, normalize, qmul, sub, v } from "../src/vec";
import type { Quat } from "../src/vec";

const DEG = Math.PI / 180;

const solved = (): Body[] => {
  const script = SCRIPTS.find((each) => each.name === "Joust") ?? SCRIPTS[0];
  if (!script) {
    throw new Error("no script");
  }
  return solveTake(synthesize(script, { fps: 30 }).take);
};

/** A rotation from Z, X and Y angles in degrees, turned in that order (R = Rz Rx Ry). */
const fromZxy = ([z, x, y]: readonly number[]): Quat =>
  qmul(
    axisAngle(v(0, 0, 1), (z ?? 0) * DEG),
    qmul(axisAngle(v(1, 0, 0), (x ?? 0) * DEG), axisAngle(v(0, 1, 0), (y ?? 0) * DEG)),
  );

test("a rotation is split into Z, X and Y angles that make it again", () => {
  for (const angles of [
    [10, 20, 30],
    [-120, 45, 170],
    [80, -89.9, 5],
    [0, 0, 0],
  ]) {
    const quat = fromZxy(angles);
    expect(angleBetween(fromZxy(zxyOf(quat)), quat)).toBeLessThan(1e-6);
  }
});

/** How far, in degrees, a bone of the clip played at frame `k` points from the same bone of the body. */
const worstBone = (clip: Clip, k: number, body: Body): number => {
  const at = clipPose(clip, clip.frames[k] ?? { root: v(0, 0, 0), rotations: [] });
  const offs = BONE_NAMES.flatMap((bone, index) => {
    const [from, to] = BONES[bone];
    const child = BONE_NAMES.findIndex((other) => BONES[other][0] === to);
    const [start, end] = [at[index], at[child]];
    if (!start || !end) {
      return [];
    }
    const real = sub(body.joints[to].p, body.joints[from].p);
    return [Math.acos(Math.min(1, dot(normalize(sub(end, start)), normalize(real)))) / DEG];
  });
  return Math.max(...offs);
};

test("a clip played back points every bone the way the solved body does", () => {
  const bodies = solved();
  const clip = clipOf(bodies, 30);
  expect(clip.frames.length).toBe(bodies.length);
  for (const k of [10, 40, 80]) {
    const body = bodies[k];
    if (body) {
      expect(worstBone(clip, k, body)).toBeLessThan(2);
    }
  }
});

test("BVH: the hierarchy has every joint and each frame has their channels", () => {
  const clip = clipOf(solved(), 30);
  const text = toBvh(clip);
  expect((text.match(/JOINT |ROOT /g) ?? []).length).toBe(clip.joints.length);
  const lines = text.trim().split("\n");
  const motion = lines.slice(lines.indexOf("MOTION") + 3);
  expect(motion.length).toBe(clip.frames.length);
  expect(motion[0]?.split(" ").length).toBe(6 + 3 * (clip.joints.length - 1));
});

test("glTF: a skinned skeleton and an animation over it, its data all there", () => {
  const clip = clipOf(solved(), 30);
  const gltf = JSON.parse(toGltf(clip)) as {
    nodes: unknown[];
    skins: { joints: number[] }[];
    animations: { channels: unknown[] }[];
    buffers: { uri: string; byteLength: number }[];
  };
  expect(gltf.skins[0]?.joints.length).toBe(gltf.nodes.length - 1);
  expect(gltf.animations[0]?.channels.length).toBe(clip.joints.length + 1);
  const buffer = gltf.buffers[0];
  const bytes = atob(buffer?.uri.split(",")[1] ?? "").length;
  expect(bytes).toBe(buffer?.byteLength ?? -1);
});

/** How far, in degrees, the fingers of the clip played at frame `k` point from the solved hands' (but the last bones). */
const worstFinger = (clip: Clip, k: number, body: Body): number => {
  const at = clipPose(clip, clip.frames[k] ?? { root: v(0, 0, 0), rotations: [] });
  const first = clip.joints.findIndex((joint) => joint.bone === FINGER_SEGMENTS[0]?.name);
  const offs = FINGER_SEGMENTS.flatMap((segment, index) => {
    const hand = body.hands[segment.side];
    const [start, end] = [at[first + index], at[first + index + 1]];
    if (!hand || segment.segment === 3 || !start || !end) {
      return [];
    }
    const real = sub(nth(hand.points, segment.to), nth(hand.points, segment.from));
    return [Math.acos(Math.min(1, dot(normalize(sub(end, start)), normalize(real)))) / DEG];
  });
  return offs.length ? Math.max(...offs) : Number.NaN;
};

test("a clip played back bends every finger the way the solved hand does", () => {
  const script = SCRIPTS.find((each) => each.name === "Reach and pinch");
  const bodies = script ? solveTake(synthesize(script, { fps: 30 }).take) : [];
  const clip = clipOf(bodies, 30);
  // Every bone, three joints a finger, and the head.
  expect(clip.joints.length).toBe(BONE_NAMES.length + 30 + 1);
  for (const k of [30, 90, 150]) {
    const body = bodies[k];
    if (body) {
      expect(worstFinger(clip, k, body)).toBeLessThan(2);
    }
  }
});
