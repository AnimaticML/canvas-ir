// A learned correction of the tracker's 3D points. MediaPipe's world landmarks are good across the image and poor in
// depth, and some of their errors are the same every time a pose comes up: a forearm raised toward the camera is
// reported pointing at it, a wrist is placed short. A small network, trained on the bench (a rigged mannequin
// rendered in thousands of made-up poses, tracked, and compared with the pose it was rendered in), says from what
// the tracker reported where each of the main bones really points. The landmarks are then moved to agree, each bone
// keeping the length the tracker gave it, so everything after (calibration, filtering, the solve) is unchanged.
//
// It learned from one mannequin under three camera setups: how far it carries to real people is for real takes to
// tell (see docs/motion.md).
import type { Landmark } from "./landmarks";
import type { CameraInfo } from "./take";
import { add, length, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";
import { nth } from "./nth";

/** A correction's weights, as the trainer writes them. Arrays of numbers are little-endian float32, base64. */
export interface CorrectionWeights {
  /** The landmarks whose positions are fed in, by index. */
  readonly points: readonly number[];
  /** The bones it corrects, in the order of its outputs, each from and to landmarks (averaged when two). */
  readonly bones: readonly {
    readonly name: string;
    readonly from: readonly number[];
    readonly to: readonly number[];
  }[];
  /** Which of those bones are moved when the correction is applied; the rest it was only trained on. */
  readonly apply: readonly string[];
  /** Each input's mean and spread over the training set. */
  readonly mean: string;
  readonly spread: string;
  /** The layers in order, each weights (inputs × outputs, row by row) and biases, rectified between layers. */
  readonly layers: readonly {
    readonly inputs: number;
    readonly outputs: number;
    readonly w: string;
    readonly b: string;
  }[];
}

/** The landmarks moved with each landmark that a bone's far end moves: what hangs from it. */
const CARRIED: Readonly<Record<number, readonly number[]>> = {
  // Shoulders carry the arms and the head; ears carry the face; elbows the forearm and hand; wrists the hand.
  11: [13, 15, 17, 19, 21],
  12: [14, 16, 18, 20, 22],
  13: [15, 17, 19, 21],
  14: [16, 18, 20, 22],
  15: [17, 19, 21],
  16: [18, 20, 22],
  25: [27, 29, 31],
  26: [28, 30, 32],
  27: [29, 31],
  28: [30, 32],
};

const HEAD = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const floats = (label: string): Float32Array => {
  const bytes = Uint8Array.from(atob(label), (text) => text.charCodeAt(0));
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
};

type Bone = CorrectionWeights["bones"][number];

interface Layer {
  readonly inputs: number;
  readonly outputs: number;
  readonly w: Float32Array;
  readonly b: Float32Array;
}

/** One frame's landmarks as the tracker gave them: in the image, and in the world. */
export interface TrackedPose {
  readonly image: readonly Landmark[];
  readonly world: readonly Landmark[];
}

const meanOf = (list: readonly number[], at: (i: number) => Vec3): Vec3 =>
  scale(list.map(at).reduce(add, v(0, 0, 0)), 1 / list.length);

/** The network's inputs for one frame, and the tracker's directions for the bones, which are among them. */
const inputsOf = (
  weights: CorrectionWeights,
  pose: TrackedPose,
  camera: CameraInfo,
): { inputs: number[]; seen: Vec3[] } => {
  const { points, bones } = weights;
  const world = pose.world.map((landmark) => v(landmark.x, -landmark.y, -landmark.z));
  const aspect = camera.width / camera.height;
  const flat = pose.image.map((landmark) => v((landmark.x - 0.5) * aspect, -(landmark.y - 0.5), 0));
  const atWorld = (i: number) => nth(world, i);
  const atImage = (i: number) => nth(flat, i);
  const hipWorld = meanOf([23, 24], atWorld);
  const hipImage = meanOf([23, 24], atImage);
  // The torso's length in the image, which scales the image points.
  const torso = length(sub(meanOf([11, 12], atImage), hipImage)) + 1e-6;
  const seen = bones.map((bone) =>
    normalize(sub(meanOf(bone.to, atWorld), meanOf(bone.from, atWorld))),
  );
  const inputs = [
    ...points.flatMap((i) => {
      const point = sub(atWorld(i), hipWorld);
      return [point.x, point.y, point.z];
    }),
    ...points.flatMap((i) => [
      (atImage(i).x - hipImage.x) / torso,
      (atImage(i).y - hipImage.y) / torso,
    ]),
    ...points.map((i) => nth(pose.image, i).visibility ?? 1),
    hipImage.x,
    hipImage.y,
    torso,
    ...seen.flatMap((vector) => [vector.x, vector.y, vector.z]),
  ];
  return { inputs, seen };
};

/** One layer of the network: weights and biases, rectified unless it is the last. */
const runLayer = (layer: Layer, input: Float32Array, rectify: boolean): Float32Array => {
  const out = Float32Array.from(layer.b);
  for (let i = 0; i < layer.inputs; i++) {
    const value = nth(input, i);
    if (value === 0) {
      continue;
    }
    const row = i * layer.outputs;
    for (let k = 0; k < layer.outputs; k++) {
      out[k] = nth(out, k) + value * nth(layer.w, row + k);
    }
  }
  return rectify ? out.map((value) => Math.max(0, value)) : out;
};

/** Whether all of a bone's landmarks were seen clearly enough to move it. */
const seenClearly = (image: readonly Landmark[], bone: Bone, visible: number): boolean =>
  Math.min(...[...bone.from, ...bone.to].map((i) => image[i]?.visibility ?? 1)) >= visible;

/** The landmarks that move when a bone's far end does: its far end and all that hangs from it. */
const carriedBy = (bone: Bone): Set<number> => {
  const moved = new Set(bone.to.flatMap((i) => [i, ...(CARRIED[i] ?? [])]));
  // The torso's far end is the shoulders: the head goes with them. The neck's is the ears: the face goes with them.
  if (bone.to.includes(11) || bone.to.includes(7)) {
    HEAD.forEach((i) => moved.add(i));
  }
  return moved;
};

/** Turns a bone of the (tracker's, y down) landmarks to point along `direction`, keeping its length. */
const turnBone = (landmarks: Landmark[], bone: Bone, direction: Vec3): void => {
  const at = (i: number): Vec3 =>
    v(nth(landmarks, i).x, -nth(landmarks, i).y, -nth(landmarks, i).z);
  const near = meanOf(bone.from, at);
  const far = meanOf(bone.to, at);
  const shift = sub(add(near, scale(direction, length(sub(far, near)))), far);
  for (const i of carriedBy(bone)) {
    const landmark = nth(landmarks, i);
    landmarks[i] = {
      ...landmark,
      x: landmark.x + shift.x,
      y: landmark.y - shift.y,
      z: landmark.z - shift.z,
    };
  }
};

export class Correction {
  private readonly mean: Float32Array;

  private readonly spread: Float32Array;

  private readonly layers: readonly Layer[];

  constructor(private readonly weights: CorrectionWeights) {
    this.mean = floats(weights.mean);
    this.spread = floats(weights.spread);
    this.layers = weights.layers.map((options) => ({
      inputs: options.inputs,
      outputs: options.outputs,
      w: floats(options.w),
      b: floats(options.b),
    }));
  }

  /** The tracker's directions for the bones, and the network's corrected ones, from one frame's landmarks. */
  directions(pose: TrackedPose, camera: CameraInfo): { seen: Vec3[]; corrected: Vec3[] } {
    const { inputs, seen } = inputsOf(this.weights, pose, camera);
    let values: Float32Array = Float32Array.from(
      inputs,
      (value, i) => (value - nth(this.mean, i)) / nth(this.spread, i),
    );
    this.layers.forEach((layer, k) => {
      values = runLayer(layer, values, k < this.layers.length - 1);
    });
    // The network says how far to turn each of the tracker's directions.
    const corrected = seen.map((vec, k) =>
      normalize(
        v(
          vec.x + nth(values, 3 * k),
          vec.y + nth(values, 3 * k + 1),
          vec.z + nth(values, 3 * k + 2),
        ),
        vec,
      ),
    );
    return { seen, corrected };
  }

  /**
   * The world landmarks moved so the corrected bones point where the network says, each keeping its length, with what
   * hangs from it moved along. Bones whose landmarks weren't seen clearly (below `visible`) are left as the tracker
   * had them.
   */
  apply(pose: TrackedPose, camera: CameraInfo, visible = 0.5): Landmark[] {
    const { corrected } = this.directions(pose, camera);
    const out = pose.world.map((landmark) => ({ ...landmark }));
    // In the order of the outputs, which goes from the torso out, so a bone's near end has already moved.
    this.weights.bones.forEach((bone, k) => {
      if (this.weights.apply.includes(bone.name) && seenClearly(pose.image, bone, visible)) {
        turnBone(out, bone, nth(corrected, k));
      }
    });
    return out;
  }
}
