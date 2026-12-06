// Depth from the other cameras in a room. Each camera sends what its trackers see, stamped with the room's clock, and
// is calibrated with each other camera on its own (peer-views.ts); each frame then gets its body points from every
// calibrated camera that sees them, where all their rays pass nearest (triangulateMany in packages/motion). With two
// cameras that is where the two rays meet; a third sees what the second can't and steadies what both see.
import {
  correctedRigs,
  packFrame,
  peopleIn,
  triangulateMany,
  unpackFrame,
} from "@canvas-ir/motion";
import type {
  CameraRig,
  Frame,
  OwnCamera,
  Pinhole,
  PlacedCamera,
  RigPeer,
  TakeOther,
} from "@canvas-ir/motion";
import { PeerViews } from "./peer-views";
import type { PeerStatus } from "./peer-views";
import type { SharedView } from "./peer-record";
import { RigWorker } from "./rig-worker";
import { saveRig, savedRig } from "./rig-store";

/** At most this often a view is sent, in ms: about every frame. */
const SEND_EVERY = 30;

type Packed = ReturnType<typeof packFrame>;

const isView = (data: unknown): data is { kind: "view" } =>
  typeof data === "object" && data !== null && "kind" in data && data.kind === "view";

const isShared = (
  data: unknown,
): data is { kind: "view"; at: number; pinhole: Pinhole; frame: Packed } =>
  isView(data) &&
  "frame" in data &&
  typeof data.frame === "object" &&
  "pinhole" in data &&
  "at" in data &&
  typeof data.at === "number";

/** A calibration sent to one other camera, `to` by name, as found by the sender. */
const isRig = (data: unknown): data is { kind: "rig"; to: string; rig: CameraRig } =>
  typeof data === "object" &&
  data !== null &&
  "kind" in data &&
  data.kind === "rig" &&
  "to" in data &&
  typeof data.to === "string" &&
  "rig" in data &&
  typeof data.rig === "object";

export interface ViewsStatus extends PeerStatus {
  /** How many cameras give depth together, this one with them. */
  readonly cameras: number;
}

/** The status with no other camera. */
const IDLE: PeerStatus = {
  pairing: false,
  moments: 0,
  rig: null,
  moved: false,
  next: null,
  fitted: false,
  offset: 0,
  restored: false,
  shared: false,
  replacing: false,
  dropped: 0,
  why: null,
  replaced: 0,
};

export class RoomViews {
  private readonly peers = new Map<string, PeerViews>();

  private readonly worker = new RigWorker();

  private lastSent = -Infinity;

  private recordingFrom: number | null = null;

  private meters: number | undefined;

  /** The room the cameras are in, whose calibrations are kept on this device; null outside one. */
  room: string | null = null;

  /** This camera's name in the room, once known. */
  me: string | null = null;

  constructor(private readonly send: (data: unknown) => void) {}

  /** The person's height in meters, when given: the cameras' distances apart come from it. */
  set height(meters: number | undefined) {
    this.meters = meters;
    for (const peer of this.peers.values()) {
      peer.height = meters;
    }
  }

  /** Sends what this camera sees, stamped with the room's clock. */
  share(frame: Frame, pinhole: Pinhole, at: number): void {
    if (!frame.pose || at - this.lastSent < SEND_EVERY) {
      return;
    }
    this.lastSent = at;
    this.send({ kind: "view", at, pinhole, frame: packFrame(frame) });
  }

  /**
   * Takes a message from a peer, arrived at `now` on the room's clock; true when it was a view or a calibration. Of two
   * cameras, the one whose name comes first calibrates for both: the other uses its calibration, reversed.
   */
  receive(peer: string, data: unknown, now: number): boolean {
    if (isRig(data)) {
      if (data.to === this.me && peer < data.to) {
        this.peerOf(peer).adopt(data.rig);
      }
      return true;
    }
    if (!isShared(data)) {
      return false;
    }
    const view: SharedView = { at: data.at, pinhole: data.pinhole, frame: unpackFrame(data.frame) };
    this.peerOf(peer).receive(view, now);
    return true;
  }

  private peerOf(name: string): PeerViews {
    const known = this.peers.get(name);
    if (known) {
      return known;
    }
    const peer = new PeerViews(name, this.worker);
    peer.height = this.meters;
    const room = this.room;
    const saved = room === null ? null : savedRig(room, name);
    if (saved) {
      peer.restore(saved);
    }
    peer.use.onShare = (rig) => {
      this.send({ kind: "rig", to: name, rig });
    };
    peer.use.onRig = (rig) => {
      if (room !== null) {
        saveRig(room, name, rig);
      }
    };
    if (this.recordingFrom !== null) {
      peer.record(this.recordingFrom);
    }
    this.peers.set(name, peer);
    return peer;
  }

  /**
   * This camera's frame with depth from every camera calibrated with it, for its first person and for each other
   * person a camera sees too; as it was until one is.
   */
  see(frame: Frame, camera: OwnCamera, at: number): Frame {
    const { pinhole } = camera;
    const peers = [...this.peers.values()];
    const seen = peers.flatMap((peer) => peer.see(frame, pinhole, at) ?? []);
    const main = triangulateMany(frame, camera, seen);
    if (!frame.people?.length) {
      return main;
    }
    const theirs = peers.map((peer) => peer.seePeople(frame, pinhole, at));
    const people = peopleIn(frame).map(({ id, frame: alone }) => {
      const met = triangulateMany(
        alone,
        camera,
        theirs.flatMap((each) => each.get(id) ?? []),
      );
      return { id, ...(met.pose ? { pose: met.pose } : {}), hands: met.hands };
    });
    return { ...main, people };
  }

  /** This camera's field of view as calibrated with the first other camera, in degrees; null before. */
  fov(pinhole: Pinhole): number | null {
    return this.first()?.fov(pinhole) ?? null;
  }

  /** The first camera calibrated with this one, else the one nearest to it. */
  private first(): PeerViews | undefined {
    const all = [...this.peers.values()];
    const moments = (peer: PeerViews) => peer.status(0).moments;
    const furthest = all.reduce<PeerViews | undefined>(
      (best, peer) => (!best || moments(peer) > moments(best) ? peer : best),
      undefined,
    );
    return all.find((peer) => peer.status(0).rig) ?? furthest;
  }

  /** Every other camera calibrated with this one, the first first, to draw. */
  get placed(): RigPeer[] {
    const first = this.first();
    const rest = [...this.peers.values()].filter((peer) => peer !== first);
    return [first, ...rest].flatMap((peer) => peer?.placed ?? []);
  }

  /** Puts a camera where it was dragged to in the 3D view: this one (id "") widened, or another moved or turned. */
  correct(edit: PlacedCamera, pinhole: Pinhole): void {
    const rigs = correctedRigs(this.placed, pinhole, edit);
    for (const [name, rig] of rigs) {
      this.peers.get(name)?.correct(rig);
    }
  }

  /** Fits a camera again from where it was put by hand (this one, id "": every other camera); true once one is used. */
  async refine(id: string): Promise<boolean> {
    const peers = [...this.peers.values()].filter((peer) => id === "" || peer.peer === id);
    const done = await Promise.all(peers.map((peer) => peer.refine()));
    return done.some(Boolean);
  }

  /** Starts keeping the other cameras' frames, for a take that starts at `start` on the room's clock. */
  record(start: number): void {
    this.recordingFrom = start;
    for (const peer of this.peers.values()) {
      peer.record(start);
    }
  }

  /** Stops keeping them, and gives what each other camera saw meanwhile. */
  recorded(): TakeOther[] {
    this.recordingFrom = null;
    return [...this.peers.values()].flatMap((peer) => peer.recorded() ?? []);
  }

  /** Forgets the cameras that have left the room. */
  keep(names: readonly string[]): void {
    for (const name of this.peers.keys()) {
      if (!names.includes(name)) {
        this.peers.delete(name);
      }
    }
  }

  /** Starts calibrating afresh with every camera. */
  reset(): void {
    this.peers.clear();
  }

  status(now: number): ViewsStatus {
    const all = [...this.peers.values()];
    const calibrated = all.filter((peer) => peer.status(now).rig).length;
    return {
      ...(this.first()?.status(now) ?? IDLE),
      pairing: all.some((peer) => peer.status(now).pairing),
      cameras: calibrated + 1,
    };
  }
}
