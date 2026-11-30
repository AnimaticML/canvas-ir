import { expect, test } from "bun:test";
import type { Directions } from "../src/bone-directions";
import { limitDirections } from "../src/limits";
import { SCRIPTS } from "../src/scripts";
import { BONES, BONE_NAMES, restPose } from "../src/skeleton";
import type { BoneName, Joints } from "../src/skeleton";
import { synthesize } from "../src/synthetic";
import { dot, normalize, sub, v } from "../src/vec";
import type { Vec3 } from "../src/vec";

const DEG = Math.PI / 180;

const directionsOf = (joints: Joints): Directions =>
  Object.fromEntries(
    BONE_NAMES.map((bone) => {
      const [from, to] = BONES[bone];
      return [
        bone,
        { dir: normalize(sub(joints[to], joints[from])), source: "seen", confidence: 1 },
      ];
    }),
  ) as Directions;

const linesOf = (joints: Joints) => ({
  hipsLeft: normalize(sub(joints.leftHip, joints.rightHip)),
  shouldersLeft: normalize(sub(joints.leftShoulder, joints.rightShoulder)),
});

const limited = (dirs: Directions): Directions => {
  const out = { ...dirs };
  limitDirections(out, { hipsLeft: v(1, 0, 0), shouldersLeft: v(1, 0, 0) });
  return out;
};

const angle = (vecA: Vec3, vecB: Vec3): number =>
  Math.acos(Math.max(-1, Math.min(1, dot(normalize(vecA), normalize(vecB))))) / DEG;

const withBone = (bone: BoneName, dir: Vec3): Directions => ({
  ...directionsOf(restPose()),
  [bone]: { dir: normalize(dir), source: "seen", confidence: 1 },
});

test("limits: every scripted movement, which a body can do, is left nearly as it was", () => {
  const moved = (joints: Joints): number => {
    const dirs = directionsOf(joints);
    const out = { ...dirs };
    limitDirections(out, linesOf(joints));
    return Math.max(...BONE_NAMES.map((bone) => angle(dirs[bone].dir, out[bone].dir)));
  };
  const worst = SCRIPTS.flatMap((script) =>
    synthesize(script, { fps: 5 }).truth.map((truth) => moved(truth.joints)),
  );
  expect(Math.max(...worst)).toBeLessThan(1);
});

test("limits: a knee seen bending forward is bent back the way a knee goes", () => {
  // Thigh straight down, shin 40° forward of it: the tracker's depth flipped.
  const out = limited(withBone("leftShin", v(0, -Math.cos(40 * DEG), Math.sin(40 * DEG))));
  expect(out.leftShin.dir.z).toBeLessThan(-0.5);
  expect(Math.abs(angle(out.leftThigh.dir, out.leftShin.dir) - 40)).toBeLessThan(4);
});

test("limits: an arm reaches only so far behind the back", () => {
  const reaching = withBone("leftUpperArm", v(0.1, -0.2, -1));
  const out = limited(reaching);
  const behind = Math.asin(-out.leftUpperArm.dir.z) / DEG;
  expect(behind).toBeCloseTo(60, 0);
  // The forearm turns with it, keeping the elbow's bend.
  expect(angle(out.leftUpperArm.dir, out.leftForearm.dir)).toBeCloseTo(
    angle(reaching.leftUpperArm.dir, reaching.leftForearm.dir),
    1,
  );
});

test("limits: an elbow doesn't fold through itself, nor a thigh swing far behind", () => {
  const folded = limited(withBone("rightForearm", v(0.99, 0.05, 0.1)));
  expect(angle(folded.rightUpperArm.dir, folded.rightForearm.dir)).toBeCloseTo(155, 0);
  const back = limited(withBone("rightThigh", v(0, -0.5, -0.87)));
  expect(angle(v(0, -1, 0), back.rightThigh.dir)).toBeCloseTo(35, 0);
});

test("limits: a thigh raised high in front, as in a kick, is allowed", () => {
  const kick = withBone("leftThigh", v(0, 0.3, 1));
  expect(angle(limited(kick).leftThigh.dir, kick.leftThigh.dir)).toBeLessThan(0.01);
});
