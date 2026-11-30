// Depth from two cameras in a room. Each camera sends what its tracker sees of the body in the image, stamped with
// the room's clock; each pairs its own frames with the other camera's nearest one in time. Pairs taken over a while,
// as the person moves, calibrate the two cameras (CameraRigCalibrator in packages/motion), and from then on each frame is
// triangulated: its body points are where the two cameras' rays meet, in meters, so depth comes from both views.
import { CameraRigCalibrator, matchesOf, residuals, triangulateFrame } from "@canvas-ir/motion";
import type { CameraRig, Frame, Landmark, Pairing, Pinhole, View } from "@canvas-ir/motion";

/** At most this often a view is sent, in ms: about every frame. */
const SEND_EVERY = 30;

/**
 * The other camera's view at a moment is blended from its two views either side, when they are at most this far
 * apart, in ms; or is its nearest view, when that is within PAIR_WITHIN.
 */
const BLEND_ACROSS = 250;

const PAIR_WITHIN = 40;

const KEEP = 2000;

/** A moment is kept for calibrating at most this often, so they spread over the person's movement. */
const KEEP_EVERY = 150;

/** How many moments calibrate first, and how many more before each later try. */
const FIRST = 40;

const AGAIN = 40;

/** How far a point may be from fitting the calibration, in squared normalized image units, as calibrate takes it. */
const TOLERANCE = 1.5e-4;

/** Once the share of points that fit falls below this, over a few seconds, a camera has moved: calibrate again. */
const MOVED = 0.45;

interface Shared {
  readonly kind: "view";
  readonly at: number;
  readonly pinhole: Pinhole;
  /** Each body point as x, y and visibility in the image, then x, y and z as the tracker places it, in meters. */
  readonly points: readonly (readonly [number, number, number, number, number, number])[];
}

const isView = (data: unknown): data is { kind: "view" } =>
  typeof data === "object" && data !== null && "kind" in data && data.kind === "view";

const isShared = (data: unknown): data is Shared =>
  isView(data) &&
  "points" in data &&
  Array.isArray(data.points) &&
  "pinhole" in data &&
  "at" in data &&
  typeof data.at === "number";

const round = (value: number): number => Math.round(value * 1e4) / 1e4;

const viewOf = (shared: Shared): View => ({
  pinhole: shared.pinhole,
  image: shared.points.map(([x, y, visibility]): Landmark => ({ x, y, z: 0, visibility })),
  world: shared.points.map(([, , visibility, x, y, z]): Landmark => ({ x, y, z, visibility })),
});

const mix = (from: readonly Landmark[], to: readonly Landmark[], share: number): Landmark[] =>
  from.map((point, index) => {
    const other = to[index] ?? point;
    const lerp = (key: "x" | "y" | "z") => point[key] + (other[key] - point[key]) * share;
    const sure = Math.min(point.visibility ?? 1, other.visibility ?? 1);
    return { x: lerp("x"), y: lerp("y"), z: lerp("z"), visibility: sure };
  });

/** A view between two, `share` of the way from the first to the second. */
const blend = (from: View, to: View, share: number): View => ({
  pinhole: to.pinhole,
  image: mix(from.image, to.image, share),
  world: mix(from.world, to.world, share),
});

export interface ViewsStatus {
  /** Whether the other camera's views are coming in and pair with this one's. */
  readonly pairing: boolean;
  readonly moments: number;
  readonly rig: CameraRig | null;
  /** Whether it is calibrating again because a camera moved. */
  readonly moved: boolean;
}

export class RoomViews {
  private readonly incoming: { at: number; view: View }[] = [];

  private calibrator = new CameraRigCalibrator();

  private rig: CameraRig | null = null;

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

  constructor(private readonly send: (data: unknown) => void) {}

  /** Sends what this camera sees, stamped with the room's clock. */
  share(frame: Frame, pinhole: Pinhole, at: number): void {
    if (!frame.pose || at - this.lastSent < SEND_EVERY) {
      return;
    }
    this.lastSent = at;
    const { image, world } = frame.pose;
    const points = image.map((point, index) => {
      const placed = world[index] ?? { x: 0, y: 0, z: 0 };
      return [point.x, point.y, point.visibility ?? 1, placed.x, placed.y, placed.z].map(round);
    });
    this.send({ kind: "view", at, pinhole, points });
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
    this.incoming.push({ at: data.at, view: viewOf(data) });
    while ((this.incoming[0]?.at ?? data.at) < data.at - KEEP) {
      this.incoming.shift();
    }
    return true;
  }

  /** The other camera's view at `at`: blended from the views either side, or the nearest when one is close enough. */
  private viewAt(at: number): View | null {
    const after = this.incoming.findIndex((each) => each.at >= at);
    const next = this.incoming[after];
    const before = after > 0 ? this.incoming[after - 1] : this.incoming.at(-1);
    if (before && next && before.at < at && next.at - before.at <= BLEND_ACROSS) {
      return blend(before.view, next.view, (at - before.at) / (next.at - before.at));
    }
    const near = [before, next].find((each) => each && Math.abs(each.at - at) <= PAIR_WITHIN);
    return near?.view ?? null;
  }

  /** This camera's frame with depth from both cameras once they are calibrated; as it was until then. */
  see(frame: Frame, pinhole: Pinhole, at: number): Frame {
    const other = this.viewAt(at);
    if (!other) {
      return frame;
    }
    this.lastPaired = at;
    const pairing = { pinhole, other };
    if (at - this.lastKept < KEEP_EVERY) {
      return this.rig ? triangulateFrame(this.rig, frame, pairing) : frame;
    }
    this.lastKept = at;
    this.watch(frame, pairing);
    if (this.calibrator.add(frame, pairing)) {
      this.recalibrate();
    }
    return this.rig ? triangulateFrame(this.rig, frame, pairing) : frame;
  }

  /** Checks the calibration still fits what the cameras see; when it stops fitting, a camera has moved. */
  private watch(frame: Frame, pairing: Pairing): void {
    if (!this.rig || !frame.pose) {
      return;
    }
    const matches = [
      ...matchesOf({ ...frame.pose, pinhole: pairing.pinhole }, pairing.other).values(),
    ];
    if (matches.length < 8) {
      return;
    }
    const fitting = residuals(this.rig.pair, matches).filter((error) => error * error < TOLERANCE);
    this.fit = 0.9 * this.fit + (0.1 * fitting.length) / matches.length;
    if (this.fit < MOVED) {
      this.restart(true);
    }
  }

  /** Calibrates once enough moments are kept, and again as more come in, keeping the better fit. */
  private recalibrate(): void {
    const moments = this.calibrator.moments;
    if (moments < FIRST || moments - this.triedAt < AGAIN) {
      return;
    }
    this.triedAt = moments;
    const rig = this.calibrator.calibrate();
    if (rig && (!this.rig || rig.inliers >= this.rig.inliers * 0.95)) {
      this.rig = rig;
      this.moved = false;
    }
  }

  /** Starts afresh when the camera paired with has left. */
  keep(peers: readonly string[]): void {
    if (this.other !== null && !peers.includes(this.other)) {
      this.reset();
    }
  }

  /** Starts calibrating afresh, as when a camera has moved. */
  reset(): void {
    this.other = null;
    this.incoming.length = 0;
    this.restart(false);
  }

  private restart(moved: boolean): void {
    this.calibrator = new CameraRigCalibrator();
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
    };
  }
}
