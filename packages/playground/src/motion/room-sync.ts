// Recording with other cameras: the motion lab joins a room (packages/rooms) on the site it is served from, learns the
// server's clock, and when anyone presses Record every camera in the room starts at one moment on that clock, and
// stops likewise. Each take keeps where its start fell on the shared clock, so the takes line up afterwards
// (offsetBetween in packages/motion). On a site without rooms (GitHub Pages), `?rooms=<origin>` names one.
import { RoomClient, roomUrl } from "@canvas-ir/rooms";
import type { Peer } from "@canvas-ir/rooms";
import { placedCameras } from "@canvas-ir/motion";
import type {
  Body,
  CameraInfo,
  Frame,
  OwnCamera,
  Pinhole,
  PlacedCamera,
  Quat,
  TakeOther,
  TakeSync,
} from "@canvas-ir/motion";
import { RoomBodies } from "./room-bodies";
import { cameraName } from "./rig-store";
import { RoomViews } from "./room-views";
import { calibratingNote, changesNote, depthNote } from "./room-notes";

/** How far ahead a start or stop is set, so it reaches every camera before it is due. */
const LEAD_MS = 800;

export interface RoomControls {
  readonly input: HTMLInputElement;
  readonly button: HTMLButtonElement;
  readonly status: HTMLElement;
}

export interface RoomActions {
  readonly record: () => void;
  readonly stop: () => void;
}

type Order = { readonly kind: "record" | "stop"; readonly at: number };

const isOrder = (data: unknown): data is Order =>
  typeof data === "object" &&
  data !== null &&
  "kind" in data &&
  (data.kind === "record" || data.kind === "stop") &&
  "at" in data &&
  typeof data.at === "number";

const localClock = (): number => performance.timeOrigin + performance.now();

/** After the room drops, joining again is tried after 1 s, then twice as long each time, up to this, in ms. */
const RETRY_MAX = 15_000;

export class RoomSync {
  private client: RoomClient | null = null;

  private room = "";

  private peers: readonly Peer[] = [];

  /** The poses the cameras in the room share. */
  private readonly bodies = new RoomBodies((data) => {
    this.client?.send(data);
  });

  /** What the cameras see, for depth from two of them. */
  private readonly views = new RoomViews((data) => {
    this.client?.send(data);
  });

  private shown = 0;

  /** Joining again after the room dropped, while waiting to. */
  private retry: ReturnType<typeof setTimeout> | null = null;

  private tries = 0;

  constructor(
    private readonly controls: RoomControls,
    private readonly actions: RoomActions,
  ) {
    controls.button.addEventListener("click", () => {
      if (this.client || this.retry) {
        this.leave();
      } else {
        this.join(controls.input.value.trim());
      }
    });
    // A link with ?room= joins that room straight away, so the same link opened on each device puts them together.
    const linked = new URLSearchParams(location.search).get("room");
    if (linked) {
      controls.input.value = linked;
      this.join(linked);
    }
  }

  /** Puts the room in the address, or takes it out, so the page can be shared or reloaded into the same room. */
  private static address(room: string | null): void {
    const url = new URL(location.href);
    if (room) {
      url.searchParams.set("room", room);
    } else {
      url.searchParams.delete("room");
    }
    history.replaceState(null, "", url);
  }

  private join(room: string): void {
    if (!room) {
      this.controls.input.focus();
      return;
    }
    const base = new URLSearchParams(location.search).get("rooms") ?? location.href;
    const name = cameraName();
    this.room = room;
    this.views.room = room;
    this.client = new RoomClient(roomUrl(room, { name, role: "camera" }, base), {
      peers: (peers) => {
        this.meet(peers);
      },
      clock: () => {
        this.show();
      },
      message: (data, from) => {
        this.hear(data, from);
      },
      closed: () => {
        this.dropped();
      },
    });
    this.controls.button.textContent = "Leave";
    RoomSync.address(room);
    this.show("Joining…");
  }

  /**
   * The room dropped, or couldn't be reached: joins again, after longer each time, until it is or Leave is pressed. The
   * calibrations with the other cameras are kept meanwhile, so depth comes back as soon as they do.
   */
  private dropped(): void {
    const client = this.client;
    if (!client) {
      return;
    }
    const why = client.you ? "Disconnected from the room" : "Couldn't reach the room server";
    this.client = null;
    this.peers = [];
    const wait = Math.min(RETRY_MAX, 1000 * 2 ** this.tries);
    this.tries += 1;
    this.show(`${why}; joining again in ${String(Math.round(wait / 1000))} s`);
    const room = this.room;
    this.retry = setTimeout(() => {
      this.retry = null;
      this.join(room);
    }, wait);
  }

  /** Who else is in the room now. */
  private meet(peers: readonly Peer[]): void {
    this.peers = peers;
    this.tries = 0;
    this.views.me = this.client?.you?.name ?? null;
    this.bodies.keep(peers.map((peer) => peer.id));
    this.views.keep(peers.map((peer) => peer.name));
    this.show();
  }

  /** A message from the room: an order to record or stop, or what another camera sees. */
  private hear(data: unknown, from: Peer | undefined): void {
    if (isOrder(data)) {
      this.schedule(data);
    } else if (
      from &&
      (this.views.receive(from.name, data, this.client?.serverNow() ?? 0) ||
        this.bodies.receive(from.id, data))
    ) {
      this.showNow();
    }
  }

  private leave(): void {
    if (this.retry) {
      clearTimeout(this.retry);
      this.retry = null;
    }
    this.tries = 0;
    const client = this.client;
    this.client = null;
    client?.leave();
    this.views.reset();
    this.peers = [];
    this.controls.button.textContent = "Join";
    RoomSync.address(null);
    this.show("");
  }

  private show(note?: string): void {
    const clock = this.client?.clock;
    const others = this.peers.length;
    const who =
      others === 0
        ? "alone so far"
        : `with ${String(others)} other camera${others === 1 ? "" : "s"}`;
    const text = clock
      ? `In room ${this.room} ${who}, clock ±${(clock.roundTrip / 2).toFixed(0)} ms${this.posesNote()}`
      : "";
    this.controls.status.textContent = note ?? text;
  }

  /** What is known of the other cameras' poses, for the status. */
  private posesNote(): string {
    const views = this.views.status(this.client?.serverNow() ?? 0);
    if (views.rig) {
      return depthNote(views) + changesNote(views);
    }
    if (views.pairing) {
      return calibratingNote(views) + changesNote(views);
    }
    const { incoming, aligned } = this.bodies.status;
    if (incoming === 0) {
      return this.peers.length
        ? "; nothing from the other camera right now: is it tracking a person?"
        : "";
    }
    return aligned === incoming
      ? "; showing one body from all cameras"
      : "; lining up the cameras: stand so each one sees both your shoulders";
  }

  /** Refreshes the status at most once a second, as poses come in. */
  private showNow(): void {
    const now = performance.now();
    if (now - this.shown > 1000) {
      this.shown = now;
      this.show();
    }
  }

  /** The frame to solve: sent to the room, and with its depth from both cameras once the two are calibrated. */
  see(frame: Frame, camera: OwnCamera): Frame {
    const at = this.client?.serverNow();
    if (at === null || at === undefined) {
      return frame;
    }
    this.views.share(frame, camera.pinhole, at);
    return this.views.see(frame, camera, at);
  }

  /**
   * Sends this camera's body to the room, and gives the body to draw: with depth from both cameras it is already the
   * whole body; before that, one fused from every camera's.
   */
  share(body: Body | null): Body | null {
    if (!this.client) {
      return body;
    }
    this.bodies.share(body);
    return this.views.status(0).rig ? body : this.bodies.fuse(body);
  }

  /** Starts (or stops) every camera in the room at one moment a little ahead. */
  order(kind: Order["kind"]): void {
    const now = this.client?.serverNow();
    if (!this.client || now === null || now === undefined) {
      this.run(kind);
      return;
    }
    const order = { kind, at: now + LEAD_MS };
    this.client.send(order);
    this.schedule(order);
  }

  private schedule(order: Order): void {
    const local = this.client?.localAt(order.at) ?? localClock();
    setTimeout(
      () => {
        this.run(order.kind);
      },
      Math.max(0, local - localClock()),
    );
  }

  private run(kind: Order["kind"]): void {
    if (kind === "record") {
      this.actions.record();
    } else {
      this.actions.stop();
    }
  }

  /** Where a take that started now falls on the room's clock, or nothing outside a room. */
  syncNow(): TakeSync | undefined {
    const client = this.client;
    const start = client?.serverNow();
    const clock = client?.clock;
    if (!client?.you || start === null || start === undefined || !clock) {
      return undefined;
    }
    this.views.record(start);
    return { room: this.room, peer: client.you.name, start, accuracy: clock.roundTrip / 2 };
  }

  /** What each other camera saw while recording, for a take that started at `syncNow`. */
  recorded(): TakeOther[] {
    return this.views.recorded();
  }

  /** The camera with its field of view as calibrated with the other camera, once it is. */
  camera(camera: CameraInfo, pinhole: Pinhole): CameraInfo {
    const fov = this.views.fov(pinhole);
    return fov === null ? camera : { ...camera, fov };
  }

  /** This camera and every other calibrated with it, as the 3D view draws them. */
  placed(pinhole: Pinhole, turn: Quat): PlacedCamera[] {
    return placedCameras(this.views.placed, pinhole, turn);
  }

  /** Puts a camera where it was dragged to in the 3D view. */
  correct(edit: PlacedCamera, pinhole: Pinhole): void {
    this.views.correct(edit, pinhole);
  }

  /** Fits a camera again from where it was put by hand in the 3D view. */
  refine(id: string): Promise<boolean> {
    return this.views.refine(id);
  }

  /** The person's height in meters, when given, for how far apart the cameras are. */
  set height(meters: number | undefined) {
    this.views.height = meters;
  }
}
