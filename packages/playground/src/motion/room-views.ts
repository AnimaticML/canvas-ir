// Depth from two cameras in a room. Each camera sends what its trackers see, stamped with the room's clock; each pairs
// its own frames with the other camera's view at the same moment (ViewTrack in packages/motion). Pairs taken over a
// while, as the person moves, calibrate the two cameras and their fields of view (CameraRigCalibrator), and from then
// on each frame is triangulated: its body points are where the two cameras' rays meet, in meters. While recording,
// the other camera's frames are kept too, so the take can be solved from both again when replayed.
import {
  bestSides,
  CalibrationGuide,
  CameraRigCalibrator,
  ViewTrack,
  fovOf,
  matchesOf,
  packFrame,
  residuals,
  triangulateFrame,
  unpackFrame,
} from "@canvas-ir/motion";
import type {
  CameraRig,
  Frame,
  Movement,
  Pairing,
  Pinhole,
  TakeOther,
  View,
} from "@canvas-ir/motion";
import { RigWorker } from "./rig-worker";
import { RoomOffset } from "./room-offset";

/** At most this often a view is sent, in ms: about every frame. */
const SEND_EVERY = 30;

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

type Packed = ReturnType<typeof packFrame>;

interface Shared {
  readonly kind: "view";
  readonly at: number;
  readonly pinhole: Pinhole;
  readonly frame: Packed;
}

const isView = (data: unknown): data is { kind: "view" } =>
  typeof data === "object" && data !== null && "kind" in data && data.kind === "view";

const isShared = (data: unknown): data is Shared =>
  isView(data) &&
  "frame" in data &&
  typeof data.frame === "object" &&
  "pinhole" in data &&
  "at" in data &&
  typeof data.at === "number";

const viewOf = (frame: Frame, pinhole: Pinhole): View | null =>
  frame.pose ? { ...frame.pose, pinhole, hands: frame.hands } : null;

export interface ViewsStatus {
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
}

interface Recording {
  readonly start: number;
  readonly frames: Frame[];
  pinhole: Pinhole | null;
}

export class RoomViews {
  private readonly track = new ViewTrack(KEEP);

  /** How far apart the two cameras' clocks are for what they see. */
  private readonly offsets = new RoomOffset();

  private calibrator = new CameraRigCalibrator();

  private readonly guide = new CalibrationGuide();

  private readonly worker = new RigWorker();

  /** Counts each fresh start, so a calibration that comes back after one is dropped. */
  private generation = 0;

  /** Whether a calibration is being worked out. */
  private calibrating = false;

  private rig: CameraRig | null = null;

  /** The focal lengths found when the fields of view were looked for, kept for later calibrations. */
  private focal: CameraRig["focal"] | null = null;

  private searchedLate = false;

  private lastSent = -Infinity;

  private lastKept = -Infinity;

  private triedAt = 0;

  private lastPaired = -Infinity;

  /** The running share of points that fit the calibration. */
  private fit = 1;

  /** Whether the calibration was dropped because a camera moved. */
  private moved = false;

  /** The camera paired with. */
  private other: string | null = null;

  private recording: Recording | null = null;

  /** The person's height in meters, when given: the cameras' distance apart comes from it. */
  height: number | undefined;

  constructor(private readonly send: (data: unknown) => void) {}

  /** Sends what this camera sees, stamped with the room's clock. */
  share(frame: Frame, pinhole: Pinhole, at: number): void {
    if (!frame.pose || at - this.lastSent < SEND_EVERY) {
      return;
    }
    this.lastSent = at;
    this.send({ kind: "view", at, pinhole, frame: packFrame(frame) });
  }

  /** Takes a message from a peer; true when it was a view. Only the first camera to send one is paired with. */
  receive(peer: string, data: unknown): boolean {
    if (!isShared(data)) {
      return false;
    }
    this.other ??= peer;
    if (peer !== this.other) {
      return true;
    }
    const frame = unpackFrame(data.frame);
    const view = viewOf(frame, data.pinhole);
    if (view) {
      this.track.add(data.at, view);
    }
    this.keepRecorded(frame, data);
    return true;
  }

  private keepRecorded(frame: Frame, data: Shared): void {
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
      ...(this.other ? { peer: this.other } : {}),
      pinhole: recording.pinhole,
      frames: recording.frames,
    };
  }

  /** This camera's frame with depth from both cameras once they are calibrated; as it was until then. */
  see(frame: Frame, pinhole: Pinhole, at: number): Frame {
    this.offsets.note(frame, at);
    if (this.rig) {
      this.offsets.update(this.rig, { pinhole, track: this.track }, at);
    }
    const other = this.track.at(this.offsets.timeFor(at, this.track));
    if (!other) {
      return frame;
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
    return this.rig ? triangulateFrame(this.rig, frame, pairing) : frame;
  }

  /** This camera's field of view as calibrated with the other, in degrees; null before. */
  fov(pinhole: Pinhole): number | null {
    return this.rig ? fovOf(pinhole.focalX * this.rig.focal.a) : null;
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
      this.restart(true);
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
    if (rig && (search || this.fitsBetter(rig))) {
      this.rig = rig;
      this.focal = rig.focal;
      this.moved = false;
    }
  }

  private fitsBetter(rig: CameraRig): boolean {
    return !this.rig || rig.inliers >= this.rig.inliers * 0.95;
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

  /** Starts afresh when the camera paired with has left. */
  keep(peers: readonly string[]): void {
    if (this.other !== null && !peers.includes(this.other)) {
      this.reset();
    }
  }

  /** Starts calibrating afresh, fields of view and all, as with another camera. */
  reset(): void {
    this.other = null;
    this.track.clear();
    this.offsets.clear();
    this.focal = null;
    this.searchedLate = false;
    this.restart(false);
  }

  /** Calibrates again, as when a camera has moved; the fields of view found are kept. */
  private restart(moved: boolean): void {
    this.calibrator = new CameraRigCalibrator();
    this.generation += 1;
    this.guide.clear();
    this.rig = null;
    this.triedAt = 0;
    this.fit = 1;
    this.moved = moved;
  }

  status(now: number): ViewsStatus {
    return {
      pairing: now - this.lastPaired < 1000,
      moments: this.calibrator.moments,
      rig: this.rig,
      moved: this.moved,
      next: this.guide.next(),
      fitted: !!this.focal && (this.focal.a !== 1 || this.focal.b !== 1),
      offset: this.offsets.offset,
    };
  }
}
