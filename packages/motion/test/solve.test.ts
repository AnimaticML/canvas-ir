import { expect, test } from "bun:test";
import {
  BONES,
  SCRIPTS,
  SETUPS,
  boneDifference,
  boneLength,
  coverage,
  distance,
  jitter,
  lag,
  loadTake,
  boneFrames,
  placeRoot,
  proportionsFor,
  randomScript,
  restPose,
  cross,
  normalize,
  rotate,
  saveTake,
  sub,
  solveTake,
  synthesize,
  v,
} from "../src";
import type { BoneName, Body, JointName } from "../src";
import { nth, present } from "../src/nth";

const script = (name: string) => present(SCRIPTS.find((script) => script.name === name));

/** Only frames where the bone's far end was seen: a bone that wasn't seen has nothing to be right about. */
const seenOnly = (bodies: readonly Body[]) => (bone: BoneName, i: number) =>
  nth(bodies, i).joints[BONES[bone][1] as JointName].source === "seen";

test("takes: save and load keep every frame, to a tenth of a millimeter", () => {
  const { take } = synthesize(script("Wave"));
  const back = loadTake(saveTake(take));
  expect(back.frames.length).toBe(take.frames.length);
  const landmarkA = nth(present(nth(take.frames, 10).pose).world, 15);
  const landmarkB = nth(present(nth(back.frames, 10).pose).world, 15);
  expect(Math.abs(landmarkA.x - landmarkB.x)).toBeLessThan(1e-4);
  expect(nth(back.frames, 10).hands.length).toBe(nth(take.frames, 10).hands.length);
  expect(() => loadTake("{}")).toThrow();
});

for (const scriptS of SCRIPTS) {
  test(`${scriptS.name}: seen bones within a few degrees of the truth`, () => {
    const { take, truth } = synthesize(scriptS, { height: 1.9 });
    const raw = solveTake(take, { filter: false });
    const boneD = boneDifference(raw, truth, seenOnly(raw));
    for (const [bone, diff] of Object.entries(boneD)) {
      if (!Number.isNaN(diff.mean)) {
        expect([bone, diff.mean < 13]).toEqual([bone, true]);
      }
    }
    const filtered = solveTake(take);
    const boneF = boneDifference(filtered, truth, seenOnly(filtered));
    for (const [bone, diff] of Object.entries(boneF)) {
      if (!Number.isNaN(diff.mean)) {
        expect([bone, diff.mean < 12]).toEqual([bone, true]);
      }
    }
  });
}

test("solving scripted takes: learns the person's proportions from what it sees", () => {
  const { take, proportions } = synthesize(script("Wave"), { height: 1.9 });
  const last = present(solveTake(take).at(-1));
  for (const key of [
    "torso",
    "shoulderWidth",
    "upperArm",
    "forearm",
    "hand",
    "thigh",
    "shin",
  ] as const) {
    expect(Math.abs(last.proportions[key] / proportions[key] - 1)).toBeLessThan(0.03);
  }
});

test("solving scripted takes: keeps every bone its length, seen or not", () => {
  const bodies = solveTake(synthesize(script("Out of frame")).take);
  // The hand's tip follows the hand's own points when they're seen.
  const bones = (Object.entries(BONES) as [BoneName, readonly [JointName, JointName]][]).filter(
    ([bone]) => !bone.endsWith("Hand"),
  );
  for (const body of bodies) {
    const wrong = bones.filter(
      ([bone, [from, to]]) =>
        Math.abs(
          distance(body.joints[from].p, body.joints[to].p) - boneLength(body.proportions, bone),
        ) >= 1e-9,
    );
    expect(wrong).toEqual([]);
  }
});

test("solving scripted takes: holds a part that leaves the frame, then eases it to where it likely is", () => {
  const bodies = solveTake(synthesize(script("Out of frame")).take);
  const sources = bodies.map((body) => body.joints.rightWrist.source);
  expect(sources[0]).toBe("seen");
  const gone = sources.indexOf("held");
  expect(gone).toBeGreaterThan(0);
  // It is seen again once the hand is back in view.
  expect(sources.lastIndexOf("seen")).toBeGreaterThan(gone);
  // A desk webcam doesn't see the legs: they are assumed seated, not left where noise put them.
  expect(nth(bodies, 60).joints.leftKnee.source).toBe("assumed");
  expect(nth(bodies, 60).joints.leftKnee.p.z).toBeGreaterThan(0.3);
});

test("solving scripted takes: smoothing takes out most of the shake for a frame or two of lag", () => {
  const { take } = synthesize(script("Joust"));
  const raw = solveTake(take, { filter: false });
  const smooth = solveTake(take);
  expect(jitter(smooth).rightWrist).toBeLessThan(jitter(raw).rightWrist / 3);
  expect(Math.abs(lag([raw, smooth], "rightWrist"))).toBeLessThanOrEqual(2);
});

test("solving scripted takes: places the body in front of the camera", () => {
  const { take, truth } = synthesize(script("Squat"));
  // Where the image puts the body, its feet not held: the scripted squat slides its feet 20 cm, as no one does.
  const bodies = solveTake(take, { lockFeet: false });
  const errors = bodies.map((body, i) =>
    body.root ? distance(body.root, nth(truth, i).root) : Infinity,
  );
  expect(errors.reduce((valueA, valueB) => valueA + valueB, 0) / errors.length).toBeLessThan(0.05);
});

test("solving scripted takes: a noiseless root comes out exact", () => {
  const { take, truth } = synthesize(script("Wave"), { worldNoise: 0, imageNoise: 0 });
  const frame = nth(take.frames, 20);
  const body = present(frame.pose).world.map((landmark) => ({
    x: landmark.x,
    y: -landmark.y,
    z: -landmark.z,
  }));
  const vec = present(
    placeRoot({ image: present(frame.pose).image, body }, take.camera, SETUPS[take.setup]),
  );
  expect(distance(vec, nth(truth, 20).root)).toBeLessThan(1e-6);
});

test("solving scripted takes: tells a pinch from an open hand", () => {
  const { take } = synthesize(script("Reach and pinch"));
  const bodies = solveTake(take);
  const pinches = bodies.map((body) => body.hands.right?.pinch ?? NaN);
  // The script pinches around its middle (fully reached), open at the start.
  expect(pinches[0]).toBeGreaterThan(0.6);
  expect(Math.min(...pinches.filter((value) => !Number.isNaN(value)))).toBeLessThan(0.3);
  const joust = solveTake(synthesize(script("Joust")).take);
  expect(present(nth(joust, 40).hands.right).curl.index).toBeGreaterThan(0.5);
});

test("solving scripted takes: reports what it saw", () => {
  const joint = coverage(solveTake(synthesize(script("Wave")).take));
  expect(joint.rightWrist).toBe(1);
});

test("bone frames: a straight leg measured a little past straight keeps its twist", () => {
  const j = restPose(proportionsFor(1.8));
  const bent = { ...j, leftKnee: { ...j.leftKnee, z: j.leftKnee.z + 0.1 } }; // the knee a little ahead: bent as knees bend
  const past = { ...j, leftKnee: { ...j.leftKnee, z: j.leftKnee.z - 0.1 } }; // a little behind: past straight
  const side = (quat: ReturnType<typeof boneFrames>["leftShin"]) => rotate(quat, v(1, 0, 0));
  expect(side(boneFrames(bent).leftShin).x).toBeGreaterThan(0.9);
  expect(side(boneFrames(past).leftShin).x).toBeGreaterThan(0.9);
});

test("depth from the image: lifting takes nothing away on a take whose 3D points are already right", () => {
  for (const script of SCRIPTS) {
    const { take, truth } = synthesize(script, { height: 1.9 });
    const off = solveTake(take, { filter: false, lift: false });
    const body = solveTake(take, { filter: false, lift: true });
    const mean = (bodies: readonly Body[]) => {
      const bone = boneDifference(bodies, truth, seenOnly(bodies));
      const values = Object.values(bone)
        .map((x) => x.mean)
        .filter(Number.isFinite);
      return values.reduce((valueA, valueB) => valueA + valueB, 0) / values.length;
    };
    expect([script.name, mean(body) <= mean(off) + 0.5]).toEqual([script.name, true]);
  }
});

test("random movements: are the same for a seed and different across seeds, and keep their bones", () => {
  const synthA = synthesize(randomScript(1), { fps: 5 });
  const synthB = synthesize(randomScript(1), { fps: 5 });
  const synthC = synthesize(randomScript(2), { fps: 5 });
  expect(nth(synthA.truth, 10).joints.leftWrist).toEqual(nth(synthB.truth, 10).joints.leftWrist);
  expect(nth(synthA.truth, 10).joints.leftWrist).not.toEqual(
    nth(synthC.truth, 10).joints.leftWrist,
  );
  for (const quat of synthA.truth) {
    for (const vec of Object.values(quat.joints)) {
      expect(Number.isFinite(vec.x + vec.y + vec.z)).toBe(true);
    }
  }
});

/** The seeds 1 to `count`. */
const seeds = (count: number): number[] => Array.from({ length: count }, (_unused, i) => i + 1);

/** The true poses of random movements for each seed from 1 to `count`. */
const randomTruth = (count: number, setup?: Parameters<typeof randomScript>[1]) =>
  seeds(count).flatMap((seed) => synthesize(randomScript(seed, setup), { fps: 2 }).truth);

const SIDES = ["left", "right"] as const;

type Truth = ReturnType<typeof randomTruth>[number];

/** Each leg's thigh direction, and how far its knee bends forward (negative: backward). */
const legsOf = (pose: Truth) => {
  const j = pose.joints;
  const hipsLeft = normalize(sub(j.leftHip, j.rightHip));
  return SIDES.map((side) => {
    const thigh = normalize(sub(j[`${side}Knee`], j[`${side}Hip`]));
    const hinge = cross(thigh, normalize(sub(j[`${side}Ankle`], j[`${side}Knee`])));
    return { thigh, bend: hinge.x * hipsLeft.x + hinge.y * hipsLeft.y + hinge.z * hipsLeft.z };
  });
};

/** Each seen foot: how high its ankle is above the lower one, and how far its length tilts from flat. */
const feetOf = (body: Body, flat: number) => {
  const j = body.joints;
  const low = Math.min(j.leftAnkle.p.y, j.rightAnkle.p.y);
  return SIDES.filter((side) => j[`${side}Toe`].source === "seen").map((side) => ({
    above: j[`${side}Ankle`].p.y - low,
    tilt: Math.abs(rotate(body.bones[`${side}Foot`], v(0, 1, 0)).y - flat),
  }));
};

test("random movements: bend both elbows the way elbows bend", () => {
  // A forearm bent backward would teach whatever learns from these that elbows do that: both arms' forearms should
  // reach forward alike, on average, and neither mostly back.
  const forward = { left: 0, right: 0 };
  const truth = randomTruth(40);
  const n = truth.length;
  for (const pose of truth) {
    for (const side of SIDES) {
      forward[side] += normalize(sub(pose.joints[`${side}Wrist`], pose.joints[`${side}Elbow`])).z;
    }
  }
  expect(forward.left / n).toBeGreaterThan(0.2);
  expect(forward.right / n).toBeGreaterThan(0.2);
  expect(Math.abs(forward.left - forward.right) / n).toBeLessThan(0.15);
});

test("random movements: standing, squat and step with knees that bend only forward", () => {
  const truth = randomTruth(30, "phone-stand");
  const legs = truth.flatMap(legsOf);
  expect(Math.min(...legs.map((leg) => leg.bend))).toBeGreaterThan(-0.01);
  const lifts = legs.filter((leg) => leg.thigh.y > -0.8).length;
  const squats = truth.filter((pose) => pose.root.y < -0.3).length;
  expect(squats).toBeGreaterThan(20);
  expect(lifts).toBeGreaterThan(20);
});

test("random movements: a standing foot on the floor lies flat, and a lifted one keeps the way it was seen", () => {
  const flat = normalize(sub(restPose().leftToe, restPose().leftAnkle)).y;
  const bodies = seeds(40).flatMap((seed) =>
    solveTake(synthesize(randomScript(seed, "phone-stand"), { fps: 4 }).take),
  );
  const feet = bodies.flatMap((body) => feetOf(body, flat));
  const standing = feet.filter((foot) => foot.above < 0.01);
  expect(Math.max(...standing.map((foot) => foot.tilt))).toBeLessThan(1e-6);
  const planted = standing.length;
  const lifted = feet.filter((foot) => foot.above > 0.2 && foot.tilt > 0.05).length;
  expect(planted).toBeGreaterThan(400);
  expect(lifted).toBeGreaterThan(8);
});

test("solving scripted takes: a camera tilted on its stand, saying which way is up, places the body on the floor", () => {
  // The tracker's own points stay upright however the camera leans, so the body's pose is right either way; where it
  // stands, from the image, is only right once the camera's tilt is known.
  const { take, truth } = synthesize(script("Squat"), { tilt: -15 });
  const misplaced = (bodies: readonly Body[]): number => {
    const off = bodies.flatMap((body, i) => {
      const [root, real] = [body.root, truth[i]?.root];
      return root && real ? [distance(root, real)] : [];
    });
    return off.reduce((sum, each) => sum + each, 0) / off.length;
  };
  const level = { ...take, camera: { ...take.camera, up: { x: 0, y: -1, z: 0 } } };
  // Feet not held: the scripted squat slides its feet, as no one does.
  const loose = { lockFeet: false };
  expect(misplaced(solveTake(take, loose))).toBeLessThan(0.05);
  expect(misplaced(solveTake(level, loose))).toBeGreaterThan(0.3);
});
