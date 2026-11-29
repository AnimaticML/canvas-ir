// Recording with other cameras: the motion lab joins a room (packages/rooms) on the site it is served from, learns the
// server's clock, and when anyone presses Record every camera in the room starts at one moment on that clock, and
// stops likewise. Each take keeps where its start fell on the shared clock, so the takes line up afterwards
// (offsetBetween in packages/motion). On a site without rooms (GitHub Pages), `?rooms=<origin>` names one.
import { RoomClient, roomUrl } from "@canvas-ir/rooms";
import type { Peer } from "@canvas-ir/rooms";
import type { TakeSync } from "@canvas-ir/motion";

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
        this.show();
      },
      clock: () => {
        this.show();
      },
      message: (data) => {
        if (isOrder(data)) {
          this.schedule(data);
        }
      },
      closed: () => {
        this.client = null;
        this.show("Left the room");
      },
    });
    this.controls.button.textContent = "Leave";
    this.show("Joining…");
  }

  private leave(): void {
    this.client?.leave();
    this.client = null;
    this.controls.button.textContent = "Join";
    this.show("");
  }

  private show(note?: string): void {
    const clock = this.client?.clock;
    const others = this.peers.length;
    const text = clock
      ? `${String(others)} other camera${others === 1 ? "" : "s"}, clock ±${(clock.roundTrip / 2).toFixed(0)} ms`
      : "";
    this.controls.status.textContent = note ?? text;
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
