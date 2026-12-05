// Depth from another camera in the room. Its views come in stamped with the room's clock, and this camera pairs each
// of its own frames with the other's view at the same moment (ViewTrack and the offset between their frames, in
// room-offset.ts). Pairs taken over a while, as the person moves, calibrate the two cameras and their fields of view
// (CameraRigCalibrator, in a worker), and from then on each frame has the other camera's view to be triangulated with
// (room-views.ts). While recording, the other camera's frames are kept too, so the take can be solved again replayed.
import {
  CalibrationGuide,
  CameraRigCalibrator,
  ViewTrack,
  bestSides,
  fovOf,
  matchesOf,
  residuals,
} from "@canvas-ir/motion";
import type {
  CameraRig,
  Frame,
  Movement,
  Pairing,
  Peer,
  Pinhole,
  RigPeer,
  TakeOther,
  View,
  Who,
} from "@canvas-ir/motion";
import type { RigWorker } from "./rig-worker";
import { PeerPeople } from "./peer-people";
import { RoomOffset } from "./room-offset";

/** How long the other camera's views are kept, in ms. */
const KEEP = 4000;

/** A moment is kept for calibrating at most this often, so they spread over the person's movement. */
const KEEP_EVERY = 150;

/** How many moments calibrate first, and how many more before each later try. */
const FIRST = 40;

const AGAIN = 40;

/** With this many moments, the person has moved enough to look for the fields of view once more. */
const LATE = 160;

/** How far a point may be from fitting the calibration, in squared normalized image units, as calibrate takes it. */
const TOLERANCE = 1.5e-4;

/** Once the share of points that fit falls below this, over a few seconds, a camera has moved: calibrate again. */
const MOVED = 0.45;

/** The other camera's frames from a little before a take's start, so its first moments have a view either side. */
const BEFORE_START = 300;

const viewOf = (frame: Frame, pinhole: Pinhole): View | null =>
  frame.pose ? { ...frame.pose, pinhole, hands: frame.hands } : null;

export interface PeerStatus {
  /** Whether the other camera's views are coming in and pair with this one's. */
  readonly pairing: boolean;
  readonly moments: number;
  readonly rig: CameraRig | null;
  /** Whether it is calibrating again because a camera moved. */
  readonly moved: boolean;
  /** What to ask the person to do next for the calibration, until every movement it needs has been seen. */
  readonly next: Movement | null;
  /** Whether the fields of view were fitted, rather than the setup's kept. */
  readonly fitted: boolean;
  /** How much later the other camera's views of a moment are stamped than this one's, in ms. */
  readonly offset: number;
  /** Whether the calibration is one kept from an earlier visit to the room. */
  readonly restored: boolean;
  /** How many times a calibration was dropped, and why the last one was. */
  readonly dropped: number;
  readonly why: Dropped | null;
  /** How many times a calibration found later replaced the one in use. */
  readonly replaced: number;
}

/** Why a calibration was dropped: a camera moved, or this camera's person turned out to be someone else there. */
export type Dropped = "moved" | "someone else";

interface Recording {
  readonly start: number;
  readonly frames: Frame[];
  pinhole: Pinhole | null;
}

/** What one other camera sent, on the room's clock. */
export interface SharedView {
  readonly at: number;
  readonly pinhole: Pinhole;
  readonly frame: Frame;
}

export class PeerViews {
  private readonly track = new ViewTrack(KEEP);

  /** Everyone else the other camera sees. */
  private readonly people = new PeerPeople(KEEP);

  /** Who in the other camera this camera's first person is. */
  private agreed: Who = "main";

  /** How far apart the two cameras' clocks are for what they see. */
  private readonly offsets = new RoomOffset();

  private calibrator = new CameraRigCalibrator();

  private readonly guide = new CalibrationGuide();

  /** Counts each fresh start, so a calibration that comes back after one is dropped. */
  private generation = 0;

  /** Whether a calibration is being worked out. */
  private calibrating = false;

  private rig: CameraRig | null = null;

  /** The focal lengths found when the fields of view were looked for, kept for later calibrations. */
  private focal: CameraRig["focal"] | null = null;

  private searchedLate = false;

  /** Whether the rig was corrected by hand, so a calibration found later doesn't replace it. */
  private corrected = false;

  private lastKept = -Infinity;

  private triedAt = 0;

  private lastPaired = -Infinity;

  /** The running share of points that fit the calibration. */
  private fit = 1;

  /** Whether the calibration was dropped because a camera moved. */
  private moved = false;

  private dropped = 0;

  private why: Dropped | null = null;

  private replaced = 0;

  private recording: Recording | null = null;

  /** The person's height in meters, when given: the cameras' distance apart comes from it. */
  height: number | undefined;

  /** Whether the rig is one kept from an earlier visit, not yet calibrated again. */
  private restored = false;

  /** Called with each rig taken, to keep it; with null when it is dropped. */
  onRig: ((rig: CameraRig | null) => void) | undefined;

  constructor(
    readonly peer: string,
    private readonly worker: RigWorker,
  ) {}

  /** Takes a view the other camera sent. */
  receive(data: SharedView): void {
    const view = viewOf(data.frame, data.pinhole);
    if (view) {
      this.track.add(data.at, view);
    }
    this.people.receive(data.at, data.frame, data.pinhole);
    this.keepRecorded(data);
  }

  private keepRecorded(data: SharedView): void {
    const frame = data.frame;
    const recording = this.recording;
    if (recording && data.at >= recording.start - BEFORE_START) {
      recording.frames.push({ ...frame, t: data.at - recording.start });
      recording.pinhole = data.pinhole;
    }
  }

  /** Starts keeping the other camera's frames, for a take that starts at `start` on the room's clock. */
  record(start: number): void {
    this.recording = { start, frames: [], pinhole: null };
  }

  /** Stops keeping them, and gives what was kept, if anything. */
  recorded(): TakeOther | undefined {
    const recording = this.recording;
    this.recording = null;
    if (!recording?.pinhole || recording.frames.length === 0) {
      return undefined;
    }
    return {
      peer: this.peer,
      pinhole: recording.pinhole,
      frames: recording.frames,
    };
  }

  /** The other camera, calibrated with this one, and its view at this frame's moment; null until it is calibrated. */
  see(frame: Frame, pinhole: Pinhole, at: number): Peer | null {
    this.agree(frame, at);
    const track = this.people.trackOf(this.track);
    this.offsets.note(frame, at);
    if (this.rig) {
      this.offsets.update(this.rig, { pinhole, track }, at);
    }
    const other = track.at(this.offsets.timeFor(at, track));
    if (!other) {
      return null;
    }
    this.lastPaired = at;
    const pairing = { pinhole, other };
    if (at - this.lastKept >= KEEP_EVERY) {
      this.lastKept = at;
      this.watch(frame, pairing);
      if (this.calibrator.add(frame, pairing)) {
        this.guide.add(frame);
        this.recalibrate();
      }
    }
    return this.rig ? { rig: this.rig, other } : null;
  }

  /** Finds who this camera's first person is in the other camera; someone else from before calibrates afresh. */
  private agree(frame: Frame, at: number): void {
    const t = this.offsets.timeFor(at, this.track);
    const was = this.agreed;
    this.agreed = this.people.agree(frame, { t, main: this.track.at(t) });
    if (this.agreed !== was) {
      this.drop("someone else");
    }
  }

  /** Each of this frame's other people the other camera sees too, with its view of them, by id; none before calibrating. */
  seePeople(frame: Frame, pinhole: Pinhole, at: number): Map<number, Peer> {
    const rig = this.rig;
    return rig
      ? this.people.see(frame, pinhole, {
          t: this.offsets.timeFor(at, this.track),
          main: this.track.at(this.offsets.timeFor(at, this.track)),
          rig,
        })
      : new Map<number, Peer>();
  }

  /** This camera's field of view as calibrated with the other, in degrees; null before. */
  fov(pinhole: Pinhole): number | null {
    return this.rig ? fovOf(pinhole.focalX * this.rig.focal.a) : null;
  }

  /** The other camera with its rig and its pinhole, to draw; null until it is calibrated. */
  get placed(): RigPeer | null {
    const pinhole = this.track.at(this.track.latest)?.pinhole;
    return this.rig && pinhole ? { peer: this.peer, rig: this.rig, pinhole } : null;
  }

  /**
   * Uses a rig corrected by hand from now on: calibrating goes on, but keeps it until a camera moves or the
   * calibration starts afresh; later ones keep its fields of view.
   */
  correct(rig: CameraRig): void {
    this.onRig?.(rig);
    this.rig = rig;
    this.focal = rig.focal;
    this.searchedLate = true;
    this.corrected = true;
    this.fit = 1;
  }

  /** Fits the rig again from where it was put by hand, its fields of view kept; true once it is used. */
  async refine(): Promise<boolean> {
    const start = this.rig;
    if (!start || this.calibrator.moments < FIRST) {
      return false;
    }
    const generation = this.generation;
    const options = { height: this.height, focal: start.focal, from: start.pair };
    const rig = await this.worker.calibrate(this.calibrator.snapshot, options);
    if (!rig || generation !== this.generation) {
      return false;
    }
    this.correct(rig);
    return true;
  }

  /** Uses a rig kept from an earlier visit until calibrating again finds one; a camera moved since drops it. */
  restore(rig: CameraRig): void {
    this.rig = rig;
    this.focal = rig.focal;
    this.searchedLate = true;
    this.restored = true;
    this.fit = 1;
  }

  /** Checks the calibration still fits what the cameras see; when it stops fitting, a camera has moved. */
  private watch(frame: Frame, pairing: Pairing): void {
    if (!this.rig || !frame.pose) {
      return;
    }
    const own = { ...frame.pose, pinhole: pairing.pinhole };
    const other = bestSides(own, pairing.other, this.rig);
    const matches = [...matchesOf(own, other, this.rig.focal).values()];
    if (matches.length < 8) {
      return;
    }
    const fitting = residuals(this.rig.pair, matches).filter((error) => error * error < TOLERANCE);
    this.fit = 0.9 * this.fit + (0.1 * fitting.length) / matches.length;
    if (this.fit < MOVED) {
      this.drop("moved");
    }
  }

  /** Calibrates once enough moments are kept, and again as more come in, keeping the better fit; in the worker. */
  private recalibrate(): void {
    const moments = this.calibrator.moments;
    if (this.calibrating || moments < FIRST || moments - this.triedAt < AGAIN) {
      return;
    }
    this.triedAt = moments;
    const search = this.searching(moments);
    const focal = search ? true : (this.focal ?? true);
    const generation = this.generation;
    this.calibrating = true;
    void this.worker
      .calibrate(this.calibrator.snapshot, { height: this.height, focal })
      .then((rig) => {
        this.calibrating = false;
        if (generation === this.generation) {
          this.take(rig, search);
        }
      });
  }

  private take(rig: CameraRig | null, search: boolean): void {
    if (rig && !this.corrected && (search || this.restored || this.fitsBetter(rig))) {
      this.replaced += this.rig ? 1 : 0;
      this.onRig?.(rig);
      this.restored = false;
      this.rig = rig;
      this.focal = rig.focal;
      this.moved = false;
    }
  }

  /** Whether a calibration found later fits at least as well as the one in use: a worse one would move the cameras about. */
  private fitsBetter(rig: CameraRig): boolean {
    return !this.rig || rig.inliers >= this.rig.inliers;
  }

  /** Whether to look for the fields of view: first, and once more when the person has moved more; then they're kept. */
  private searching(moments: number): boolean {
    if (this.focal === null) {
      return true;
    }
    if (this.searchedLate || moments < LATE) {
      return false;
    }
    this.searchedLate = true;
    return true;
  }

  /** Starts calibrating afresh, fields of view and all, as with another camera. */
  reset(): void {
    this.track.clear();
    this.people.clear();
    this.agreed = "main";
    this.offsets.clear();
    this.focal = null;
    this.searchedLate = false;
    this.restart(false);
  }

  /** Drops the calibration in use, if any, and calibrates again; the fields of view found are kept. */
  private drop(why: Dropped): void {
    if (this.rig) {
      this.dropped += 1;
      this.why = why;
    }
    this.restart(why === "moved");
  }

  /** Calibrates again, as when a camera has moved; the fields of view found are kept. */
  private restart(moved: boolean): void {
    this.calibrator = new CameraRigCalibrator();
    this.generation += 1;
    this.guide.clear();
    if (this.rig) {
      this.onRig?.(null);
    }
    this.rig = null;
    this.corrected = false;
    this.restored = false;
    this.triedAt = 0;
    this.fit = 1;
    this.moved = moved;
  }

  status(now: number): PeerStatus {
    return {
      pairing: now - this.lastPaired < 1000,
      moments: this.calibrator.moments,
      rig: this.rig,
      moved: this.moved,
      next: this.guide.next(),
      fitted: !!this.focal && (this.focal.a !== 1 || this.focal.b !== 1),
      offset: this.offsets.offset,
      restored: this.restored,
      dropped: this.dropped,
      why: this.why,
      replaced: this.replaced,
    };
  }
}
