// Recording with other cameras: the motion lab joins a room (packages/rooms) on the site it is served from, learns the
// server's clock, and when anyone presses Record every camera in the room starts at one moment on that clock, and
// stops likewise. Each take keeps where its start fell on the shared clock, so the takes line up afterwards
// (offsetBetween in packages/motion). On a site without rooms (GitHub Pages), `?rooms=<origin>` names one.
import { RoomClient, roomUrl } from "@canvas-ir/rooms";
import type { Peer } from "@canvas-ir/rooms";
import type { Body, TakeSync } from "@canvas-ir/motion";
import { RoomBodies } from "./room-bodies";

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

export class RoomSync {
  private client: RoomClient | null = null;

  private room = "";

  private peers: readonly Peer[] = [];

  /** The poses the cameras in the room share. */
  private readonly bodies = new RoomBodies((data) => {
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
    const name = `camera-${Math.random().toString(36).slice(2, 6)}`;
    this.room = room;
    this.client = new RoomClient(roomUrl(room, { name, role: "camera" }, base), {
      peers: (peers) => {
        this.peers = peers;
        this.bodies.keep(peers.map((peer) => peer.id));
        this.show();
      },
      clock: () => {
        this.show();
      },
      message: (data, from) => {
        if (isOrder(data)) {
          this.schedule(data);
        } else if (from && this.bodies.receive(from.id, data)) {
          this.showNow();
        }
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

  private leave(): void {
    const client = this.client;
    this.client = null;
    client?.leave();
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
    const { incoming, aligned } = this.bodies.status;
    if (incoming === 0) {
      return "";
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

  /** Sends this camera's body to the room, and gives the body to draw: fused with the other cameras' when in a room. */
  share(body: Body | null): Body | null {
    if (!this.client) {
      return body;
    }
    this.bodies.share(body);
    return this.bodies.fuse(body);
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
    return { room: this.room, peer: client.you.name, start, accuracy: clock.roundTrip / 2 };
  }
}
