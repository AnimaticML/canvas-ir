// What the world does to a body each frame: the objects it is told of and the tables it finds where hands rest on
// what the detector saw (surfaces.ts), the body kept out of them and its hands laid on them (contact.ts).
import { reachHands } from "./arm-reach";
import { Contacts, standOutOf } from "./contact";
import type { Refining } from "./lift";
import { unlevel } from "./level";
import { projection } from "./place-root";
import type { Setup } from "./setups";
import type { Joints, Proportions } from "./skeleton";
import { moveHands } from "./solve-hands";
import type { Hung } from "./solve-hands";
import { Surfaces } from "./surfaces";
import type { CameraInfo, Frame } from "./take";
import type { Quat, Vec3 } from "./vec";
import type { WorldObject } from "./world-objects";

/** The frame, how it was seen, and the objects known. */
interface Seen {
  readonly frame: Frame;
  readonly camera: CameraInfo;
  readonly setup: Setup;
  readonly turn: Quat;
  readonly world: readonly WorldObject[];
  readonly root: Vec3 | null;
}

type Placed = { root: Vec3; joints: Joints; proportions: Proportions };

export class Touching {
  private readonly contacts = new Contacts();

  private readonly surfaces = new Surfaces();

  /** The hung hands, and where the body stands, with the world's objects touched and kept out of. */
  next(refining: Refining, hands: Hung, seen: Seen): { hands: Hung; stood: Vec3 | null } {
    const { root } = seen;
    if (!root) {
      return { hands, stood: root };
    }
    const { joints } = hands;
    const body = { root, joints, proportions: refining.proportions };
    const world = [...seen.world, ...this.surfacesOf(seen, body)];
    if (!world.length) {
      return { hands, stood: root };
    }
    const stood = standOutOf(body, world);
    const touch = this.contacts.next(refining.t, { ...body, root: stood }, world);
    return { hands: moveHands(hands, reachHands(refining, joints, touch.reach)), stood };
  }

  /** The tables found where hands rested on objects the detector saw. */
  private surfacesOf(seen: Seen, body: Placed): WorldObject[] {
    const { objects } = seen.frame;
    if (!objects) {
      return [];
    }
    const { focalX, aspect } = projection(seen.camera, seen.setup);
    const toImage = (point: Vec3) => {
      const camera = unlevel(point, seen.turn);
      return camera.z < -0.01
        ? {
            x: 0.5 + (focalX * camera.x) / -camera.z,
            y: 0.5 - (focalX * camera.y) / -camera.z / aspect,
          }
        : null;
    };
    return this.surfaces.next({ t: seen.frame.t, objects, toImage }, body);
  }

  reset(): void {
    this.contacts.reset();
    this.surfaces.reset();
  }
}
