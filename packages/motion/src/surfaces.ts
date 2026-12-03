// Tables found by hand. An object detector finds a table's box in the image but not how far away it is or how high
// its top is. A hand that comes to rest inside that box, and stays still for a moment, is taken to be on it: the top
// is where that hand's underside was, and the table spreads from there as wide as its box is at that distance. From
// then on the table is one of the world's objects (world-objects.ts): hands that rest on it again come to the same
// height, and nothing goes through it (contact.ts). It is forgotten once the detector stops seeing it.
import { hitBody } from "./hit-body";
import type { Capsule } from "./hit-body";
import { SURFACE_NAMES, inBox } from "./objects";
import type { SeenObject } from "./objects";
import type { Joints, Proportions } from "./skeleton";
import { add, distance, median, v } from "./vec";
import type { Vec3 } from "./vec";
import type { WorldObject } from "./world-objects";

/** A hand still this long, in ms, slower than this, in meters a second, is resting. */
const REST = 300;

const STILL = 0.15;

/** How far outside a table's box, in shares of the image, a hand's underside still counts as on it. */
const NEAR = 0.02;

/** How many of the last frames of a rest say where the top is. */
const SETTLED = 5;

/** How far the found table reaches toward and away from the camera from where the hand rested, in meters. */
const DEEP = 0.4;

/** How long a table not seen is kept, in ms. */
const KEEP = 1500;

/** How to put a point in the body's space into the image: shares of its width and height. */
export type ToImage = (point: Vec3) => { x: number; y: number } | null;

type Side = "left" | "right";

interface Resting {
  since: number;
  wrist: Vec3;
  bottoms: number[];
}

interface Found {
  readonly name: string;
  readonly object: WorldObject;
  seen: number;
}

/** The lowest point of a hand's capsule. */
const bottomOf = (hand: Capsule): number => Math.min(hand.from.y, hand.to.y) - hand.radius;

export class Surfaces {
  private found: Found[] = [];

  private resting: Partial<Record<Side, Resting>> = {};

  /** The tables known at time `t` (ms), from the objects seen and the body standing at `root`. */
  next(
    at: { t: number; objects: readonly SeenObject[]; toImage: ToImage },
    body: { root: Vec3; joints: Joints; proportions: Proportions },
  ): WorldObject[] {
    const tables = at.objects.filter((object) => SURFACE_NAMES.includes(object.name));
    for (const table of this.found) {
      if (tables.some((each) => each.name === table.name)) {
        table.seen = at.t;
      }
    }
    this.found = this.found.filter((table) => at.t - table.seen < KEEP);
    const hands = hitBody(body.joints, body.root, body.proportions);
    for (const side of ["left", "right"] as const) {
      const hand = hands.find((capsule) => capsule.name === `${side}Hand`);
      const wrist = add(body.root, body.joints[`${side}Wrist`]);
      const table =
        hand && this.restingOn(side, { t: at.t, wrist, hand }, { tables, toImage: at.toImage });
      if (table && !this.found.some((each) => each.name === table.name)) {
        this.found.push({
          name: table.name,
          object: this.tableAt(side, table, at.toImage),
          seen: at.t,
        });
      }
    }
    return this.found.map((table) => table.object);
  }

  /** The table a hand has rested inside the box of for long enough, if any. */
  private restingOn(
    side: Side,
    hand: { t: number; wrist: Vec3; hand: Capsule },
    seen: { tables: readonly SeenObject[]; toImage: ToImage },
  ): SeenObject | undefined {
    const { tables, toImage } = seen;
    // The underside of the hand, which is on the table's top when the hand rests on it; the top's edge in the image
    // may be a little under it, as the detector draws it.
    const under = toImage(v(hand.wrist.x, bottomOf(hand.hand), hand.wrist.z));
    const table = under ? tables.find((each) => inBox(each.box, under, NEAR)) : undefined;
    const was = this.resting[side];
    const still =
      was && distance(was.wrist, hand.wrist) < STILL * ((hand.t - was.since) / 1000 + 0.1);
    if (!table) {
      this.resting = { ...this.resting, [side]: undefined };
      return undefined;
    }
    if (!was || !still) {
      this.resting[side] = { since: hand.t, wrist: hand.wrist, bottoms: [bottomOf(hand.hand)] };
      return undefined;
    }
    was.bottoms.push(bottomOf(hand.hand));
    return hand.t - was.since >= REST ? table : undefined;
  }

  /** The table whose top is under where a hand rested, as wide as its box at that distance from the camera. */
  private tableAt(side: Side, table: SeenObject, toImage: ToImage): WorldObject {
    const rest = this.resting[side];
    const wrist = rest?.wrist ?? v(0, 0, 0);
    // The latest of what was gathered, after the hand has settled.
    const top = median((rest?.bottoms ?? [wrist.y]).slice(-SETTLED));
    this.resting = { ...this.resting, [side]: undefined };
    // How many meters a share of the image's width is at the hand's distance.
    const sideways = toImage(add(wrist, v(1, 0, 0)));
    const here = toImage(wrist);
    const perShare = sideways && here ? 1 / Math.max(1e-6, Math.abs(sideways.x - here.x)) : 1;
    const middle = here ? (table.box.x + table.box.width / 2 - here.x) * perShare : 0;
    return {
      kind: "box",
      name: table.name,
      center: v(wrist.x + middle, top - 0.05, wrist.z),
      half: v((table.box.width * perShare) / 2, 0.05, DEEP),
    };
  }

  reset(): void {
    this.found = [];
    this.resting = {};
  }
}
