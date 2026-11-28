import { describe, expect, test } from "bun:test";
import { Correction, P, SCRIPTS, distance, synthesize, v } from "../src";
import type { CorrectionWeights, Landmark } from "../src";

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
  const take = synthesize(SCRIPTS[0]!, { fps: 5 }).take;
  return { pose: take.frames[3]!.pose!, camera: take.camera };
};

const WIDTH = (landmark: Landmark) => v(landmark.x, -landmark.y, -landmark.z);

describe("correction", () => {
  test("that turns nothing leaves the landmarks where they were", () => {
    const { pose, camera } = frame();
    const out = fixed([0, 0, 0, 0, 0, 0]).apply(pose.image, pose.world, camera);
    for (let i = 0; i < out.length; i++) {
      expect(out[i]!.x).toBeCloseTo(pose.world[i]!.x, 6);
      expect(out[i]!.z).toBeCloseTo(pose.world[i]!.z, 6);
    }
  });

  test("turns a bone where it says, keeps its length, and moves what hangs from it along", () => {
    const { pose, camera } = frame();
    const correction = fixed([0, 0, 0, 0, 0, 0.8], ["leftUpperArm"]);
    const { corrected } = correction.directions(pose.image, pose.world, camera);
    const out = correction.apply(pose.image, pose.world, camera);
    const [valueS, valueE, w] = [P.leftShoulder, P.leftElbow, P.leftWrist];
    expect(distance(WIDTH(out[valueS]!), WIDTH(pose.world[valueS]!))).toBeCloseTo(0, 6);
    expect(distance(WIDTH(out[valueS]!), WIDTH(out[valueE]!))).toBeCloseTo(
      distance(WIDTH(pose.world[valueS]!), WIDTH(pose.world[valueE]!)),
      5,
    );
    const vec = WIDTH(out[valueE]!);
    const dir = v(
      vec.x - WIDTH(out[valueS]!).x,
      vec.y - WIDTH(out[valueS]!).y,
      vec.z - WIDTH(out[valueS]!).z,
    );
    const len = Math.hypot(dir.x, dir.y, dir.z);
    expect(dir.x / len).toBeCloseTo(corrected[1]!.x, 5);
    expect(dir.z / len).toBeCloseTo(corrected[1]!.z, 5);
    // The forearm keeps its own length and direction: it moved with the elbow.
    expect(distance(WIDTH(out[valueE]!), WIDTH(out[w]!))).toBeCloseTo(
      distance(WIDTH(pose.world[valueE]!), WIDTH(pose.world[w]!)),
      5,
    );
    // The other arm and the torso weren't touched.
    expect(out[P.rightElbow]).toEqual(pose.world[P.rightElbow]!);
    expect(out[P.leftHip]).toEqual(pose.world[P.leftHip]!);
  });

  test("leaves bones it wasn't asked to apply, and those not seen", () => {
    const { pose, camera } = frame();
    const near = (landmarkA: Landmark, landmarkB: Landmark) =>
      expect(distance(WIDTH(landmarkA), WIDTH(landmarkB))).toBeCloseTo(0, 6);
    near(
      fixed([0, 0, 0, 0, 0, 0.8], ["hips"]).apply(pose.image, pose.world, camera)[P.leftElbow]!,
      pose.world[P.leftElbow]!,
    );
    const hidden = pose.image.map((landmark, i) =>
      i === P.leftElbow ? { ...landmark, visibility: 0.1 } : landmark,
    );
    near(
      fixed([0, 0, 0, 0, 0, 0.8]).apply(hidden, pose.world, camera)[P.leftElbow]!,
      pose.world[P.leftElbow]!,
    );
  });
});
