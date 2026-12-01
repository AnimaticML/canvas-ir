// How far apart the two cameras' clocks are for what they see, found as the person moves (offsetOf in
// packages/motion): every few seconds, this camera's frames of a moment ago are matched against the other camera's
// views either side of them, and the offset is the middle of the last few found. A frame is then paired with the other
// camera's view at its own time plus the offset; when that is later than the other's latest view, with the latest.
import { offsetOf } from "@canvas-ir/motion";
import type { CameraRig, Frame, Pinhole, ViewTrack } from "@canvas-ir/motion";
import { median } from "@canvas-ir/motion";

/** How often the offset is looked for, in ms. */
const EVERY = 5000;

/** This camera's frames are kept this long, and those of the last little while are left out, its views not yet in. */
const KEEP = 3500;

const SETTLE = 300;

/** How many of the offsets found are kept, for their middle one. */
const KEPT = 5;

export class RoomOffset {
  private readonly own: Frame[] = [];

  private readonly found: number[] = [];

  private triedAt = -Infinity;

  /** What to add to this camera's time for the same moment in the other's views, in ms. */
  offset = 0;

  /** Notes a frame of this camera's, at its time on the room's clock. */
  note(frame: Frame, at: number): void {
    if (!frame.pose) {
      return;
    }
    this.own.push({ ...frame, t: at });
    while ((this.own[0]?.t ?? at) < at - KEEP) {
      this.own.shift();
    }
  }

  /** Looks for the offset again, now and then, once the cameras are calibrated. */
  update(rig: CameraRig, seen: { pinhole: Pinhole; track: ViewTrack }, now: number): void {
    if (now - this.triedAt < EVERY) {
      return;
    }
    this.triedAt = now;
    const frames = this.own.filter((frame) => frame.t < now - SETTLE);
    if (frames.length < 30) {
      return;
    }
    this.found.push(offsetOf(rig, { frames, ...seen }));
    if (this.found.length > KEPT) {
      this.found.shift();
    }
    this.offset = median(this.found);
  }

  /** The time to take the other camera's view at, for this camera's frame at `at`. */
  timeFor(at: number, track: ViewTrack): number {
    return Math.min(at + this.offset, track.latest);
  }

  clear(): void {
    this.own.length = 0;
    this.found.length = 0;
    this.triedAt = -Infinity;
    this.offset = 0;
  }
}
