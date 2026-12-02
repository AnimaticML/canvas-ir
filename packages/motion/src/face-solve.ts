// The face over time: each expression weight and the head's turn smoothed lightly (a blink is over in a few frames, so
// less than the body), kept a moment through a frame or two without a face, and let go after.
import { FACE_SHAPES, headTurn } from "./face";
import type { FaceObservation, FaceShape } from "./face";
import { OneEuro } from "./filter";
import type { FilterOptions } from "./filter";
import { IDENTITY, qmul, qnormalize } from "./vec";
import type { Quat } from "./vec";

/** A face as solved: each shape's weight, and which way the head is turned. */
export interface FaceState {
  /** Each shape's weight, 0 to 1, by ARKit's name (face.ts). */
  readonly weights: Readonly<Record<FaceShape, number>>;
  /** The head's turn from upright and facing the camera, in body space; null when it couldn't be told. */
  readonly head: Quat | null;
}

/** Expressions change fast: smoothed only where they hold still. */
const WEIGHTS: FilterOptions = { minCutoff: 4, beta: 0.5, dCutoff: 1 };

const HEAD: FilterOptions = { minCutoff: 1.5, beta: 2, dCutoff: 1 };

/** How long, in ms, the face is kept through frames without one. */
const HOLD = 250;

const AXES = ["x", "y", "z", "w"] as const;

export class FaceFilter {
  private readonly weights = FACE_SHAPES.map(() => new OneEuro(WEIGHTS));

  private readonly head = AXES.map(() => new OneEuro(HEAD));

  private last: { state: FaceState; t: number; head: Quat | null } | null = null;

  /**
   * The face at `t`, from what the tracker saw (or nothing), with `turn` levelling the camera (level.ts) and `aspect`
   * the image's width over its height.
   */
  next(
    face: FaceObservation | undefined,
    t: number,
    view: { aspect: number; turn: Quat },
  ): FaceState | undefined {
    if (!face) {
      return this.held(t);
    }
    const weights = Object.fromEntries(
      FACE_SHAPES.map((shape, i) => [shape, this.weights[i]?.next(face.weights[i] ?? 0, t) ?? 0]),
    ) as Record<FaceShape, number>;
    const seen = headTurn(face, view.aspect);
    const head = seen && this.smoothHead(qmul(view.turn, seen), t);
    const state = { weights, head };
    this.last = { state, t, head };
    return state;
  }

  /** The head's turn smoothed, each time on the same side as the last (a turn and its negative are the same). */
  private smoothHead(turn: Quat, t: number): Quat {
    const was = this.last?.head ?? IDENTITY;
    const same = turn.x * was.x + turn.y * was.y + turn.z * was.z + turn.w * was.w >= 0 ? 1 : -1;
    const [x, y, z, w] = AXES.map((axis, i) => this.head[i]?.next(turn[axis] * same, t) ?? 0);
    return qnormalize({ x: x ?? 0, y: y ?? 0, z: z ?? 0, w: w ?? 1 });
  }

  private held(t: number): FaceState | undefined {
    const last = this.last;
    if (last && t - last.t <= HOLD) {
      return last.state;
    }
    this.reset();
    return undefined;
  }

  reset(): void {
    this.last = null;
    for (const filter of [...this.weights, ...this.head]) {
      filter.reset();
    }
  }
}
