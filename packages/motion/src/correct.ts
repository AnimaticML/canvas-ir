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

export class Correction {
  private readonly mean: Float32Array;

  private readonly spread: Float32Array;

  private readonly layers: { inputs: number; outputs: number; w: Float32Array; b: Float32Array }[];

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
  directions(
    image: readonly Landmark[],
    world: readonly Landmark[],
    camera: CameraInfo,
  ): { seen: Vec3[]; corrected: Vec3[] } {
    const { points, bones } = this.weights;
    const WIDTH = world.map((landmark) => v(landmark.x, -landmark.y, -landmark.z));
    const aspect = camera.width / camera.height;
    const point = image.map((landmark) => ({
      x: (landmark.x - 0.5) * aspect,
      y: -(landmark.y - 0.5),
    }));
    const avg = (list: readonly number[], at: (i: number) => Vec3): Vec3 =>
      scale(list.map(at).reduce(add, v(0, 0, 0)), 1 / list.length);
    const hipW = avg([23, 24], (i) => nth(WIDTH, i));
    const at2 = (i: number) => v(nth(point, i).x, nth(point, i).y, 0);
    const hipI = avg([23, 24], at2);
    const number = length(sub(avg([11, 12], at2), hipI)) + 1e-6;
    const seen = bones.map((options) =>
      normalize(
        sub(
          avg(options.to, (i) => nth(WIDTH, i)),
          avg(options.from, (i) => nth(WIDTH, i)),
        ),
      ),
    );
    const x: number[] = [];
    for (const i of points) {
      x.push(nth(WIDTH, i).x - hipW.x, nth(WIDTH, i).y - hipW.y, nth(WIDTH, i).z - hipW.z);
    }
    for (const i of points) {
      x.push((nth(point, i).x - hipI.x) / number, (nth(point, i).y - hipI.y) / number);
    }
    for (const i of points) {
      x.push(nth(image, i).visibility ?? 1);
    }
    x.push(hipI.x, hipI.y, number);
    for (const vector of seen) {
      x.push(vector.x, vector.y, vector.z);
    }
    let h = Float32Array.from(x, (value, i) => (value - nth(this.mean, i)) / nth(this.spread, i));
    this.layers.forEach((layer, k) => {
      const out = Float32Array.from(layer.b);
      for (let i = 0; i < layer.inputs; i++) {
        const high = nth(h, i);
        if (high === 0) {
          continue;
        }
        const row = i * layer.outputs;
        for (let amount = 0; amount < layer.outputs; amount++) {
          out[amount]! += high * nth(layer.w, row + amount);
        }
      }
      if (k < this.layers.length - 1) {
        for (let value = 0; value < layer.outputs; value++) {
          out[value] = Math.max(0, nth(out, value));
        }
      }
      h = out;
    });
    // The network says how far to turn each of the tracker's directions.
    const corrected = seen.map((vec, k) =>
      normalize(
        v(vec.x + nth(h, 3 * k), vec.y + nth(h, 3 * k + 1), vec.z + nth(h, 3 * k + 2)),
        vec,
      ),
    );
    return { seen, corrected };
  }

  /**
   * The world landmarks moved so the corrected bones point where the network says, each keeping its length, with what
   * hangs from it moved along. Bones whose landmarks weren't seen clearly are left as the tracker had them.
   */
  apply(
    image: readonly Landmark[],
    world: readonly Landmark[],
    camera: CameraInfo,
    visible = 0.5,
  ): Landmark[] {
    const { corrected } = this.directions(image, world, camera);
    const out = world.map((landmark) => ({ ...landmark }));
    const vector = (i: number): Vec3 => v(nth(out, i).x, -nth(out, i).y, -nth(out, i).z);
    const move = (i: number, vec: Vec3) => {
      out[i] = {
        ...nth(out, i),
        x: nth(out, i).x + vec.x,
        y: nth(out, i).y - vec.y,
        z: nth(out, i).z - vec.z,
      };
    };
    const avg = (list: readonly number[]): Vec3 =>
      scale(list.map(vector).reduce(add, v(0, 0, 0)), 1 / list.length);
    // In the order of the outputs, which goes from the torso out, so a bone's near end has already moved.
    this.weights.bones.forEach((options, k) => {
      if (!this.weights.apply.includes(options.name)) {
        return;
      }
      if (
        Math.min(...[...options.from, ...options.to].map((i) => image[i]?.visibility ?? 1)) <
        visible
      ) {
        return;
      }
      const near = avg(options.from);
      const far = avg(options.to);
      const vec = sub(add(near, scale(nth(corrected, k), length(sub(far, near)))), far);
      const moved = new Set<number>();
      for (const i of options.to) {
        for (const j of [i, ...(CARRIED[i] ?? [])]) {
          moved.add(j);
        }
      }
      // The torso's far end is the shoulders: the head goes with them. The neck's is the ears: the face goes with them.
      if (options.to.includes(11) || options.to.includes(7)) {
        for (const j of HEAD) {
          moved.add(j);
        }
      }
      for (const j of moved) {
        move(j, vec);
      }
    });
    return out;
  }
}
