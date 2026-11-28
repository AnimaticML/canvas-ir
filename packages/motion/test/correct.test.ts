import { describe, expect, test } from "bun:test";
import { Correction, P, SCRIPTS, distance, synthesize, v } from "../src";
import type { CorrectionWeights, Landmark } from "../src";
import { nth } from "../src/nth";

const b64 = (values: number[]) => Buffer.from(new Float32Array(values).buffer).toString("base64");

const BONES = [
  { name: "hips", from: [23, 24], to: [11, 12] },
  { name: "leftUpperArm", from: [11], to: [13] },
];

const POINTS = [11, 12, 13, 15, 23, 24];

const inputs = POINTS.length * 6 + 3 + BONES.length * 3;

/** A one-layer "network" whose outputs are fixed: zero turns nothing, others turn the bones by that much. */
const fixed = (outputs: number[], apply = BONES.map((spec) => spec.name)): Correction => {
  const weights: CorrectionWeights = {
    points: POINTS,
    bones: BONES,
    apply,
    mean: b64(Array(inputs).fill(0)),
    spread: b64(Array(inputs).fill(1)),
    layers: [
      {
        inputs,
        outputs: outputs.length,
        w: b64(Array(inputs * outputs.length).fill(0)),
        b: b64(outputs),
      },
    ],
  };
  return new Correction(weights);
};

const frame = () => {
  const take = synthesize(nth(SCRIPTS, 0), { fps: 5 }).take;
  return { pose: nth(take.frames, 3).pose!, camera: take.camera };
};

const WIDTH = (landmark: Landmark) => v(landmark.x, -landmark.y, -landmark.z);

describe("correction", () => {
  test("that turns nothing leaves the landmarks where they were", () => {
    const { pose, camera } = frame();
    const out = fixed([0, 0, 0, 0, 0, 0]).apply(pose.image, pose.world, camera);
    for (let i = 0; i < out.length; i++) {
      expect(nth(out, i).x).toBeCloseTo(nth(pose.world, i).x, 6);
      expect(nth(out, i).z).toBeCloseTo(nth(pose.world, i).z, 6);
    }
  });

  test("turns a bone where it says, keeps its length, and moves what hangs from it along", () => {
    const { pose, camera } = frame();
    const correction = fixed([0, 0, 0, 0, 0, 0.8], ["leftUpperArm"]);
    const { corrected } = correction.directions(pose.image, pose.world, camera);
    const out = correction.apply(pose.image, pose.world, camera);
    const [valueS, valueE, w] = [P.leftShoulder, P.leftElbow, P.leftWrist];
    expect(distance(WIDTH(nth(out, valueS)), WIDTH(nth(pose.world, valueS)))).toBeCloseTo(0, 6);
    expect(distance(WIDTH(nth(out, valueS)), WIDTH(nth(out, valueE)))).toBeCloseTo(
      distance(WIDTH(nth(pose.world, valueS)), WIDTH(nth(pose.world, valueE))),
      5,
    );
    const vec = WIDTH(nth(out, valueE));
    const dir = v(
      vec.x - WIDTH(nth(out, valueS)).x,
      vec.y - WIDTH(nth(out, valueS)).y,
      vec.z - WIDTH(nth(out, valueS)).z,
    );
    const len = Math.hypot(dir.x, dir.y, dir.z);
    expect(dir.x / len).toBeCloseTo(nth(corrected, 1).x, 5);
    expect(dir.z / len).toBeCloseTo(nth(corrected, 1).z, 5);
    // The forearm keeps its own length and direction: it moved with the elbow.
    expect(distance(WIDTH(nth(out, valueE)), WIDTH(nth(out, w)))).toBeCloseTo(
      distance(WIDTH(nth(pose.world, valueE)), WIDTH(nth(pose.world, w))),
      5,
    );
    // The other arm and the torso weren't touched.
    expect(out[P.rightElbow]).toEqual(nth(pose.world, P.rightElbow));
    expect(out[P.leftHip]).toEqual(nth(pose.world, P.leftHip));
  });

  test("leaves bones it wasn't asked to apply, and those not seen", () => {
    const { pose, camera } = frame();
    const near = (landmarkA: Landmark, landmarkB: Landmark) => {
      expect(distance(WIDTH(landmarkA), WIDTH(landmarkB))).toBeCloseTo(0, 6);
    };
    near(
      nth(fixed([0, 0, 0, 0, 0, 0.8], ["hips"]).apply(pose.image, pose.world, camera), P.leftElbow),
      nth(pose.world, P.leftElbow),
    );
    const hidden = pose.image.map((landmark, i) =>
      i === P.leftElbow ? { ...landmark, visibility: 0.1 } : landmark,
    );
    near(
      nth(fixed([0, 0, 0, 0, 0, 0.8]).apply(hidden, pose.world, camera), P.leftElbow),
      nth(pose.world, P.leftElbow),
    );
  });
});
