// What is kept of another camera for a take while recording: its frames, and what happens live with its calibration
// (LiveEvent in packages/motion): every calibration taken, turned down or dropped, gaps in its views, and a state at
// each kept moment, at times on the take's clock.
import type {
  CameraRig,
  Dropped,
  Frame,
  LiveEvent,
  LiveRig,
  LiveState,
  Pinhole,
  RigSource,
  TakeOther,
} from "@canvas-ir/motion";

/** What one other camera sent, on the room's clock. */
export interface SharedView {
  readonly at: number;
  readonly pinhole: Pinhole;
  readonly frame: Frame;
}

/** The other camera's frames from a little before a take's start, so its first moments have a view either side. */
const BEFORE_START = 300;

/** A pause between the other camera's views longer than this, in ms, is kept as a gap. */
const GAP = 250;

/** A calibration as kept in the take, without the person's limb lengths. */
const keptRig = (rig: CameraRig): LiveRig => ({
  pair: rig.pair,
  baseline: rig.baseline,
  inliers: rig.inliers,
  focal: rig.focal,
  stretch: rig.stretch,
  ...(rig.swapped === undefined ? {} : { swapped: rig.swapped }),
});

export class PeerRecord {
  private start: number | null = null;

  private events: LiveEvent[] = [];

  private frames: Frame[] = [];

  private pinhole: Pinhole | null = null;

  private lastArrived: number | null = null;

  /** The room's time of the latest frame seen, for what happens between frames. */
  now = 0;

  /** Starts keeping, for a take that starts at `start` on the room's clock; with the calibration in use, if any. */
  record(start: number, rig: CameraRig | null): void {
    this.start = start;
    this.events = [];
    this.frames = [];
    this.pinhole = null;
    if (rig) {
      this.rig("start", rig);
    }
  }

  /** Keeps a frame the other camera sent, while recording. */
  keep(data: SharedView): void {
    if (this.start !== null && data.at >= this.start - BEFORE_START) {
      this.frames.push({ ...data.frame, t: data.at - this.start });
      this.pinhole = data.pinhole;
    }
  }

  /** Stops keeping, and gives what was kept of the camera named `peer`, if it sent anything. */
  recorded(peer: string): TakeOther | undefined {
    this.start = null;
    const { pinhole, frames } = this;
    return pinhole && frames.length ? { peer, pinhole, frames, live: this.events } : undefined;
  }

  private add(event: (t: number) => LiveEvent, at = this.now): void {
    if (this.start !== null) {
      this.events.push(event(Math.round(at - this.start)));
    }
  }

  /** A view arrived from the other camera, at this time on the room's clock. */
  arrived(at: number): void {
    const last = this.lastArrived;
    this.lastArrived = at;
    if (last !== null && at - last > GAP) {
      this.add((t) => ({ t, kind: "gap", ms: Math.round(at - last) }), at);
    }
  }

  state(state: Omit<LiveState, "t" | "kind">): void {
    const round = (value: number) => Math.round(value * 1000) / 1000;
    this.add((t) => ({
      t,
      kind: "state",
      ...state,
      fit: round(state.fit),
      offset: Math.round(state.offset),
      age: Math.round(state.age),
      stale: Math.round(state.stale),
    }));
  }

  rig(how: RigSource, rig: CameraRig): void {
    this.add((t) => ({ t, kind: "rig", how, rig: keptRig(rig) }));
  }

  turnedDown(rig: CameraRig): void {
    this.add((t) => ({ t, kind: "turned down", rig: keptRig(rig) }));
  }

  dropped(why: Dropped, fit: number): void {
    this.add((t) => ({ t, kind: "dropped", why, fit: Math.round(fit * 1000) / 1000 }));
  }
}
