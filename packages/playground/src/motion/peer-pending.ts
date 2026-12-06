// This camera's latest frames, held until the other camera's views of the same moment have come in. A frame is only
// kept for calibrating once its moment is in, so a view that arrives late over the network is never taken for the
// moment it missed: a fast movement would then look like two cameras that disagree.
import type { Frame, Pinhole } from "@canvas-ir/motion";

/** How long a frame is held for the other camera's views, in ms. */
const HOLD = 1500;

export interface PendingFrame {
  readonly frame: Frame;
  readonly pinhole: Pinhole;
  /** Its time on the room's clock. */
  readonly at: number;
}

export class PendingFrames {
  private readonly frames: PendingFrame[] = [];

  add(pending: PendingFrame): void {
    if (!pending.frame.pose) {
      return;
    }
    this.frames.push(pending);
    while ((this.frames[0]?.at ?? pending.at) < pending.at - HOLD) {
      this.frames.shift();
    }
  }

  /** The latest frame whose moment the other camera's views have reached, by `reached` on this camera's time; those before it are let go. */
  settled(reached: number): PendingFrame | null {
    let found: PendingFrame | null = null;
    while (this.frames[0] && this.frames[0].at <= reached) {
      found = this.frames.shift() ?? null;
    }
    return found;
  }

  clear(): void {
    this.frames.length = 0;
  }
}
