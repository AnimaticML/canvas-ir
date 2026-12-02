// Feet that stay put. Where the body stands comes from the image, frame by frame, and wanders by a few millimeters a
// frame even when the person stands still, and the legs shake a little about the hips, so a planted foot slides: the
// first thing anyone notices in motion capture. A foot is planted while it is the lower of the two (kept until the
// other is clearly lower), or both are, while they are about as low. Each planted foot is held where it was put down:
// the body is moved to keep the planted feet there on average, and each leg is turned to reach its own (leg-reach.ts).
// Where they are held leaks back over a couple of seconds toward where the image puts them, and is never more than
// 8 cm from it, so the body never drifts far and a foot that really slides is let go.
import { add, length, lerp, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";

/** How much lower one ankle must be than the other, in meters, to be the only planted one. */
const SWITCH = 0.02;

/** The furthest a held foot is kept from where the image puts it, in meters: past that, it is taken to be moving. */
const HOLD = 0.08;

/** How long it takes a held foot to leak most of the way back to where the image puts it, in seconds. */
const LEAK = 5;

type Side = "left" | "right";

type Ankles = Readonly<Record<Side, Vec3>>;

/** Where the body stands, and where each planted ankle should be from its hips. */
export interface Stood {
  readonly root: Vec3;
  readonly reach: Partial<Record<Side, Vec3>>;
}

export class FootLock {
  /** Where each planted ankle was put down, in the camera's space. */
  private anchors: Partial<Record<Side, Vec3>> = {};

  /** What the body was moved by last. */
  private moved = v(0, 0, 0);

  private last = -Infinity;

  /** Where to put the body at time `t` (ms), from where the image puts it and where its ankles are from its hips. */
  next(t: number, root: Vec3, ankles: Ankles): Stood {
    const dt = Math.min(0.5, Math.max(0, (t - this.last) / 1000));
    this.last = t;
    const sides = this.plantedOf(ankles);
    const leak = 1 - Math.exp(-dt / LEAK);
    const anchors: Partial<Record<Side, Vec3>> = {};
    for (const side of sides) {
      const seen = add(root, ankles[side]);
      // A foot newly put down is put where the body, as moved so far, has it.
      const held = lerp(this.anchors[side] ?? add(seen, this.moved), seen, leak);
      const off = sub(held, seen);
      anchors[side] = add(seen, scale(off, Math.min(1, HOLD / (length(off) || 1))));
    }
    this.anchors = anchors;
    const offsets = sides.map((side) => sub(anchors[side] ?? root, add(root, ankles[side])));
    this.moved = scale(
      offsets.reduce((sum, each) => add(sum, each), v(0, 0, 0)),
      1 / offsets.length,
    );
    const stood = add(root, this.moved);
    const reach = Object.fromEntries(
      sides.map((side) => [side, sub(anchors[side] ?? stood, stood)]),
    ) as Stood["reach"];
    return { root: stood, reach };
  }

  /** Starts again: nothing planted. */
  reset(): void {
    this.anchors = {};
    this.moved = v(0, 0, 0);
    this.last = -Infinity;
  }

  /** The planted feet: both while they are about as low; else the lower, kept until the other is clearly lower. */
  private plantedOf(ankles: Ankles): Side[] {
    const apart = ankles.left.y - ankles.right.y;
    if (Math.abs(apart) < SWITCH / 2) {
      return ["left", "right"];
    }
    const lower: Side = apart < 0 ? "left" : "right";
    const held = Object.keys(this.anchors) as Side[];
    return held.length === 1 && Math.abs(apart) < SWITCH ? held : [lower];
  }
}
