// Hands on things, and nothing through them. With the world's objects known (world-objects.ts), a hand coming to rest
// near a surface is put on it and held there while the image keeps it close, as a planted foot is (foot-lock.ts); a
// hand or the hips seen inside an object are put back out of it. The arms are then turned to reach their hands
// (arm-reach.ts). What the image says still leads: a held hand leaks back toward where it is seen, and lets go as
// soon as it is seen lifted away.
import { capsuleSurface, hitBody, moved, pushOut } from "./hit-body";
import type { Capsule } from "./hit-body";
import type { Joints, Proportions } from "./skeleton";
import { add, distance, length, lerp, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";
import type { WorldObject } from "./world-objects";

/** A slow hand this near a surface, in meters, is put on it... */
const SNAP = 0.05;

/** ...as long as it moves slower than this, in meters a second... */
const SLOW = 0.6;

/** ...and held there until it is seen this far off it. */
const RELEASE = 0.08;

/** How long a held hand takes to leak most of the way back to where it is seen along the surface, in seconds. */
const LEAK = 0.7;

type Side = "left" | "right";

const SIDES: readonly Side[] = ["left", "right"];

/** Where each hand should be, as its wrist from the hips, and which hands are on something. */
export interface Touch {
  readonly reach: Partial<Record<Side, Vec3>>;
  readonly touching: readonly Side[];
}

/**
 * A wrist kept at `wrist`, moved along the surface's normal so its hand just lies on it: the hand turns as it is seen
 * to, and a held wrist would otherwise dip its fingers in or lift them off.
 */
const settle = (
  seen: { hand: Capsule; wrist: Vec3 },
  wrist: Vec3,
  world: readonly WorldObject[],
): Vec3 => {
  const surface = capsuleSurface(moved(seen.hand, sub(wrist, seen.wrist)), world);
  return surface ? add(wrist, scale(surface.normal, -surface.distance)) : wrist;
};

export class Contacts {
  private held: Partial<Record<Side, Vec3>> = {};

  private wrists: Partial<Record<Side, Vec3>> = {};

  private last = -Infinity;

  /** Where to put each hand at time `t` (ms): its joints in body space put at `root`, among these objects. */
  next(
    t: number,
    body: { root: Vec3; joints: Joints; proportions: Proportions },
    world: readonly WorldObject[],
  ): Touch {
    const dt = Math.min(0.5, Math.max(1e-3, (t - this.last) / 1000));
    this.last = t;
    const capsules = hitBody(body.joints, body.root, body.proportions);
    const reach: Partial<Record<Side, Vec3>> = {};
    for (const side of SIDES) {
      const wrist = add(body.root, body.joints[`${side}Wrist`]);
      const speed = distance(wrist, this.wrists[side] ?? wrist) / dt;
      this.wrists[side] = wrist;
      const hand = capsules.find((capsule) => capsule.name === `${side}Hand`);
      const target =
        hand && this.handAt(side, { hand, wrist, speed, leak: 1 - Math.exp(-dt / LEAK) }, world);
      if (target) {
        reach[side] = sub(target, body.root);
      }
    }
    return { reach, touching: SIDES.filter((side) => this.held[side]) };
  }

  /** Where one hand's wrist should be: held on a surface, pushed out of one, or left where it is seen (undefined). */
  private handAt(
    side: Side,
    seen: { hand: Capsule; wrist: Vec3; speed: number; leak: number },
    world: readonly WorldObject[],
  ): Vec3 | undefined {
    const surface = capsuleSurface(seen.hand, world);
    if (!surface || surface.distance > RELEASE || (!this.held[side] && surface.distance > SNAP)) {
      this.held = { ...this.held, [side]: undefined };
      return undefined;
    }
    // Where the image puts the wrist, with the hand moved onto the surface.
    const onto = add(seen.wrist, scale(surface.normal, -surface.distance));
    const held = this.held[side];
    if (held) {
      this.held[side] = settle(seen, lerp(held, onto, seen.leak), world);
      return this.held[side];
    }
    if (seen.speed < SLOW) {
      this.held[side] = onto;
      return onto;
    }
    return surface.distance < 0 ? onto : undefined;
  }

  reset(): void {
    this.held = {};
    this.wrists = {};
    this.last = -Infinity;
  }
}

/** Where the body stands, moved out of any object its hips or thighs are seen inside (sitting on a box seen too low). */
export const standOutOf = (
  body: { root: Vec3; joints: Joints; proportions: Proportions },
  world: readonly WorldObject[],
): Vec3 => {
  const seat = hitBody(body.joints, body.root, body.proportions).filter((capsule) =>
    ["hips", "leftThigh", "rightThigh"].includes(capsule.name),
  );
  const pushes = seat.map((capsule) => pushOut(capsule, world));
  const most = pushes.reduce(
    (best, each) => (length(each) > length(best) ? each : best),
    v(0, 0, 0),
  );
  return add(body.root, most);
};
