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
import type { ViewsStatus } from "./room-views";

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

/** Where the calibration in use came from, when not found here just now. */
const keptNote = (views: ViewsStatus): string => {
  if (views.shared) {
    return " (calibrated by the other camera)";
  }
  return views.restored ? " (as calibrated last time)" : "";
};

/** The status once the cameras give depth together: how far apart, how steady the body, and the fields of view. */
const depthNote = (views: ViewsStatus): string => {
  const rig = views.rig;
  if (!rig) {
    return "";
  }
  const steady = `limbs steady to ${(rig.stretch * 100).toFixed(0)}%`;
  const delay =
    Math.abs(views.offset) >= 10
      ? `, ${String(Math.round(views.offset))} ms between their frames`
      : "";
  const which = views.cameras > 2 ? `${String(views.cameras)} cameras` : "both cameras";
  const kept = keptNote(views);
  const apart = `; depth from ${which}${kept}, ${rig.baseline.toFixed(2)} m apart${delay}, ${steady}`;
  if (views.fitted) {
    return `${apart}, fields of view fitted`;
  }
  return views.next ? `${apart}; to fit the fields of view, ${views.next.text}` : apart;
};

/** How often the calibration was dropped or replaced, to tell an unsteady one from a steady one; empty while never. */
const changesNote = (views: ViewsStatus): string => {
  const parts = [
    views.dropped
      ? `redone ${String(views.dropped)}× (last: ${views.why === "moved" ? "views stopped agreeing" : "picked someone else"})`
      : "",
    views.replaced ? `replaced ${String(views.replaced)}×` : "",
    views.replacing ? "finding a new one meanwhile" : "",
  ].filter(Boolean);
  return parts.length ? ` [calibration ${parts.join(", ")}]` : "";
};

/** The status while the cameras calibrate: how far along, and what to do next. */
const calibratingNote = (views: ViewsStatus): string => {
  const why = views.moved ? "a camera moved, calibrating again" : "calibrating the cameras";
  const count = `${String(Math.min(views.moments, 40))} of 40`;
  return `; ${why}, ${count}: ${views.next ? `now ${views.next.text}` : "keep moving"}`;
};

const localClock = (): number => performance.timeOrigin + performance.now();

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

  constructor(
    private readonly controls: RoomControls,
    private readonly actions: RoomActions,
  ) {
    controls.button.addEventListener("click", () => {
      if (this.client) {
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
        if (!this.client) {
          return;
        }
        const reached = this.client.you !== null;
        this.client = null;
        this.peers = [];
        this.controls.button.textContent = "Join";
        this.show(reached ? "Disconnected from the room" : "Couldn't reach the room server");
      },
    });
    this.controls.button.textContent = "Leave";
    RoomSync.address(room);
    this.show("Joining…");
  }

  /** Who else is in the room now. */
  private meet(peers: readonly Peer[]): void {
    this.peers = peers;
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
