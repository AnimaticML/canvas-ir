// The setup picked for the person, so they need not choose one: a rear camera looks at someone else; a front camera
// that keeps seeing the knees and ankles is a phone on a stand seeing all of someone, and one that doesn't is a webcam
// on a desk. The choice follows the last couple of seconds and changes only when they clearly say otherwise.
import { P } from "@canvas-ir/motion";
import type { Frame, SetupId } from "@canvas-ir/motion";

/** How many frames the choice looks back over, and the share of them that must see the legs to say "stand". */
const WINDOW = 45;

const STANDING = 0.6;

const SITTING = 0.25;

const LEGS = [P.leftKnee, P.rightKnee, P.leftAnkle, P.rightAnkle];

const legsSeen = (frame: Frame): boolean =>
  LEGS.filter((index) => (frame.pose?.image[index]?.visibility ?? 0) > 0.6).length >= 3;

export class AutoSetup {
  private readonly recent: boolean[] = [];

  private chosen: SetupId;

  constructor(private readonly facing: "user" | "environment") {
    this.chosen = facing === "user" ? "desk" : "rear-person";
  }

  get setup(): SetupId {
    return this.chosen;
  }

  /** Takes a frame; true when the choice changed. */
  see(frame: Frame): boolean {
    if (this.facing !== "user" || !frame.pose) {
      return false;
    }
    this.recent.push(legsSeen(frame));
    if (this.recent.length > WINDOW) {
      this.recent.shift();
    }
    if (this.recent.length < WINDOW) {
      return false;
    }
    const next = AutoSetup.choose(this.recent.filter(Boolean).length / WINDOW) ?? this.chosen;
    const changed = next !== this.chosen;
    this.chosen = next;
    return changed;
  }

  /** The setup the share of frames seeing the legs says, or null when it is in between and says nothing new. */
  private static choose(share: number): SetupId | null {
    if (share >= STANDING) {
      return "phone-stand";
    }
    return share <= SITTING ? "desk" : null;
  }
}
