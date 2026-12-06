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
  Dropped,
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
import { PeerRecord } from "./peer-record";
import { RigInUse } from "./peer-rig";
import type { SharedView } from "./peer-record";
import { PeerPeople } from "./peer-people";
import { PendingFrames } from "./peer-pending";
import { RoomOffset } from "./room-offset";

/**
 * The other camera's view of a moment whose view hasn't arrived yet is its latest carried on, at most this far ahead,
 * in ms; further ahead, the frame gets no depth from it.
 */
const AHEAD = 250;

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
  /** Whether the calibration is the other camera's, sent from there. */
  readonly shared: boolean;
  /** Whether the calibration in use is kept while a new one is found, as it stopped fitting or the person changed. */
  readonly replacing: boolean;
  /** How many times a calibration was dropped, and why the last one was. */
  readonly dropped: number;
  readonly why: Dropped | null;
  /** How many times a calibration found later replaced the one in use. */
  readonly replaced: number;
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

  /** The focal lengths found when the fields of view were looked for, kept for later calibrations. */
  private focal: CameraRig["focal"] | null = null;

  private searchedLate = false;

  private lastKept = -Infinity;

  private triedAt = 0;

  private lastPaired = -Infinity;

  /** The running share of points that fit the calibration. */
  private fit = 1;

  /** Whether the calibration was dropped because a camera moved. */
  private moved = false;

  private dropped = 0;

  private why: Dropped | null = null;

  /** What is kept for a take while recording: the other camera's frames, and what happens with the calibration. */
  private readonly kept = new PeerRecord();

  /** The calibration in use, and where it came from. */
  readonly use = new RigInUse(this.kept);

  /** This camera's frames, until the other camera's views of their moments are in. */
  private readonly pending = new PendingFrames();

  /** The person's height in meters, when given: the cameras' distance apart comes from it. */
  height: number | undefined;

  constructor(
    readonly peer: string,
    private readonly worker: RigWorker,
  ) {}

  /** Takes a view the other camera sent, as it arrived at `arrived` on the room's clock. */
  receive(data: SharedView, arrived: number): void {
    this.kept.arrived(arrived);
    const view = viewOf(data.frame, data.pinhole);
    if (view) {
      this.track.add(data.at, view);
    }
    this.people.receive(data.at, data.frame, data.pinhole);
    this.kept.keep(data);
  }

  /** Starts keeping the other camera's frames, for a take that starts at `start` on the room's clock. */
  record(start: number): void {
    this.kept.record(start, this.use.rig);
  }

  /** Stops keeping them, and gives what was kept, if anything. */
  recorded(): TakeOther | undefined {
    return this.kept.recorded(this.peer);
  }

  /** The other camera, calibrated with this one, and its view at this frame's moment; null until it is calibrated. */
  see(frame: Frame, pinhole: Pinhole, at: number): Peer | null {
    this.kept.now = at;
    this.agree(frame, at);
    const track = this.people.trackOf(this.track);
    this.offsets.note(frame, at);
    if (this.use.rig) {
      this.offsets.update(this.use.rig, { pinhole, track }, at);
    }
    this.pending.add({ frame, pinhole, at });
    const wanted = at + this.offsets.offset;
    if (at - this.lastKept >= KEEP_EVERY && this.keepSettled(track)) {
      this.lastKept = at;
      this.logState(at, { latest: track.latest, wanted });
    }
    this.use.share(at);
    const other = track.ahead(wanted, AHEAD);
    if (!other) {
      return null;
    }
    this.lastPaired = at;
    return this.use.rig ? { rig: this.use.rig, other } : null;
  }

  /** Keeps the latest frame whose moment the other camera's views have reached, paired with its view then. */
  private keepSettled(track: ViewTrack): boolean {
    const offset = this.offsets.offset;
    const settled = this.pending.settled(track.latest - offset);
    const other = settled && track.at(settled.at + offset);
    if (!settled || !other) {
      return false;
    }
    this.keep(settled.frame, { pinhole: settled.pinhole, other });
    return true;
  }

  /** Uses the other camera's calibration, sent from there, instead of one found here, until it sends another. */
  adopt(theirs: CameraRig): void {
    this.use.adopt(theirs);
    this.focal = this.use.rig?.focal ?? this.focal;
    this.fit = 1;
  }

  /** Keeps a moment for calibrating, after checking the calibration in use still fits it. */
  private keep(frame: Frame, pairing: Pairing): void {
    this.watch(frame, pairing);
    if (this.calibrator.add(frame, pairing)) {
      this.guide.add(frame);
      this.recalibrate();
    }
  }

  private logState(at: number, times: { latest: number; wanted: number }): void {
    this.kept.state({
      fit: this.fit,
      moments: this.calibrator.moments,
      offset: this.offsets.offset,
      age: at - times.latest,
      ahead: Math.max(0, times.wanted - times.latest),
      rig: this.use.rig !== null,
    });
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
    const rig = this.use.rig;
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
    return this.use.rig ? fovOf(pinhole.focalX * this.use.rig.focal.a) : null;
  }

  /** The other camera with its rig and its pinhole, to draw; null until it is calibrated. */
  get placed(): RigPeer | null {
    const pinhole = this.track.at(this.track.latest)?.pinhole;
    return this.use.rig && pinhole ? { peer: this.peer, rig: this.use.rig, pinhole } : null;
  }

  /**
   * Uses a rig corrected by hand from now on: calibrating goes on, but keeps it until a camera moves or the
   * calibration starts afresh; later ones keep its fields of view.
   */
  correct(rig: CameraRig): void {
    this.use.correct(rig);
    this.focal = rig.focal;
    this.searchedLate = true;
    this.fit = 1;
  }

  /** Fits the rig again from where it was put by hand, its fields of view kept; true once it is used. */
  async refine(): Promise<boolean> {
    const start = this.use.rig;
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
    this.use.restore(rig);
    this.focal = rig.focal;
    this.searchedLate = true;
    this.fit = 1;
  }

  /** Checks the calibration still fits what the cameras see; when it stops fitting, a camera has moved. */
  private watch(frame: Frame, pairing: Pairing): void {
    const rig = this.use.rig;
    if (!rig || !frame.pose || this.use.replacing || this.use.shared) {
      return;
    }
    const own = { ...frame.pose, pinhole: pairing.pinhole };
    const other = bestSides(own, pairing.other, rig);
    const matches = [...matchesOf(own, other, rig.focal).values()];
    if (matches.length < 8) {
      return;
    }
    const fitting = residuals(rig.pair, matches).filter((error) => error * error < TOLERANCE);
    this.fit = 0.9 * this.fit + (0.1 * fitting.length) / matches.length;
    if (this.fit < MOVED) {
      this.drop("moved");
    }
  }

  /** Calibrates once enough moments are kept, and again as more come in, keeping the better fit; in the worker. */
  private recalibrate(): void {
    const moments = this.calibrator.moments;
    if (this.calibrating || this.use.shared || moments < FIRST || moments - this.triedAt < AGAIN) {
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
    if (rig && this.use.offer(rig, search)) {
      this.focal = rig.focal;
      this.moved = false;
    }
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
    this.use.forget();
  }

  /** Calibrates again, keeping the calibration in use, if any, until a new one is found; the fields of view found are kept. */
  private drop(why: Dropped): void {
    if (this.use.rig) {
      this.kept.dropped(why, this.fit);
      this.dropped += 1;
      this.why = why;
    }
    this.restart(why === "moved");
  }

  /**
   * Calibrates again from the next moments, as when a camera has moved; the calibration in use is kept until a new one
   * replaces it, so the other camera doesn't vanish meanwhile, and the fields of view found are kept.
   */
  private restart(moved: boolean): void {
    this.calibrator = new CameraRigCalibrator();
    this.generation += 1;
    this.guide.clear();
    this.pending.clear();
    this.triedAt = 0;
    this.fit = 1;
    this.moved = moved;
    this.use.replace();
  }

  status(now: number): PeerStatus {
    return {
      pairing: now - this.lastPaired < 1000,
      moments: this.calibrator.moments,
      rig: this.use.rig,
      moved: this.moved,
      next: this.guide.next(),
      fitted: !!this.focal && (this.focal.a !== 1 || this.focal.b !== 1),
      offset: this.offsets.offset,
      restored: this.use.restored,
      shared: this.use.shared,
      replacing: this.use.replacing,
      dropped: this.dropped,
      why: this.why,
      replaced: this.use.replaced,
    };
  }
}
