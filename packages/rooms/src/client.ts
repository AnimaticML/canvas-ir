// A page in a room: it joins, keeps who else is there, and pings until it knows the server's clock, then keeps
// pinging now and then so the estimate follows any drift. The socket and the clock are passed in, so tests can
// stand in for both.
import { estimate } from "./clock";
import type { Estimate, Sample } from "./clock";
import { ROOM } from "./protocol";
import type { Peer, ServerMessage } from "./protocol";

/** What the client needs of a WebSocket. */
export interface RoomSocket {
  send(text: string): void;
  close(): void;
}

/** What a socket tells the client. */
export interface SocketEvents {
  readonly message: (data: unknown) => void;
  readonly closed: () => void;
}

/** A browser WebSocket to `url`. */
const webSocket = (url: string, events: SocketEvents): RoomSocket => {
  const socket = new WebSocket(url);
  socket.onmessage = (event) => {
    events.message(event.data);
  };
  socket.onclose = () => {
    events.closed();
  };
  return socket;
};

export interface RoomHandlers {
  /** Someone else in the room sent `data`, stamped with the server's clock. */
  readonly message?: (data: unknown, from: Peer | undefined, server: number) => void;
  /** Who else is in the room changed. */
  readonly peers?: (peers: readonly Peer[]) => void;
  /** The estimate of the server's clock got better or moved. */
  readonly clock?: (estimate: Estimate) => void;
  readonly closed?: () => void;
}

export interface RoomOptions {
  /** Opens the socket. Default a browser WebSocket. */
  readonly connect?: (url: string, on: SocketEvents) => RoomSocket;
  /** The device's clock in ms. Default `performance.timeOrigin + performance.now()`. */
  readonly now?: () => number;
  readonly timers?: {
    readonly every: (period: number, run: () => void) => () => void;
  };
}

/** Quick pings right after joining, then one every few seconds; the last few dozen are kept. */
const BURST = 8;

const BURST_MS = 120;

const STEADY_MS = 4000;

const KEPT = 32;

const intervals = {
  every: (period: number, run: () => void): (() => void) => {
    const handle = setInterval(run, period);
    return () => {
      clearInterval(handle);
    };
  },
};

export class RoomClient {
  /** Who this page is in the room, once welcomed. */
  you: Peer | null = null;

  private readonly others = new Map<string, Peer>();

  private samples: Sample[] = [];

  private best: Estimate | null = null;

  private readonly socket: RoomSocket;

  private readonly now: () => number;

  private stopPinging: () => void = () => undefined;

  constructor(
    url: string,
    private readonly handlers: RoomHandlers,
    private readonly options: RoomOptions = {},
  ) {
    this.now = options.now ?? (() => performance.timeOrigin + performance.now());
    this.socket = (options.connect ?? webSocket)(url, {
      message: (data) => {
        this.receive(data);
      },
      closed: () => {
        this.stopPinging();
        this.handlers.closed?.();
      },
    });
  }

  get peers(): readonly Peer[] {
    return [...this.others.values()];
  }

  /** The estimate of the server's clock, or null before the first pong. */
  get clock(): Estimate | null {
    return this.best;
  }

  /** The server's clock now, or null while it is not yet known. */
  serverNow(): number | null {
    return this.best ? this.now() + this.best.offset : null;
  }

  /** The device's clock at a time on the server's. */
  localAt(server: number): number | null {
    return this.best ? server - this.best.offset : null;
  }

  /** Sends `data` to everyone else in the room, or to one of them. */
  send(data: unknown, to?: string): void {
    this.socket.send(
      JSON.stringify(to === undefined ? { type: "send", data } : { type: "send", data, to }),
    );
  }

  /** Sends `data` to the World the room holds; its answers come from the peer `ROOM`. */
  world(data: unknown): void {
    this.socket.send(JSON.stringify({ type: "world", data }));
  }

  ping(): void {
    this.socket.send(JSON.stringify({ type: "ping", sent: this.now() }));
  }

  leave(): void {
    this.stopPinging();
    this.socket.close();
  }

  private receive(data: unknown): void {
    if (typeof data !== "string") {
      return;
    }
    const message = JSON.parse(data) as ServerMessage;
    switch (message.type) {
      case "welcome":
        this.welcome(message.you, message.peers);
        return;
      case "joined":
      case "left":
        this.moved(message);
        return;
      case "pong":
        this.pong(message.sent, message.server);
        return;
      case "message":
        this.handlers.message?.(message.data, this.sender(message.from), message.server);
        return;
      default:
    }
  }

  private sender(id: string): Peer | undefined {
    return id === ROOM.id ? ROOM : this.others.get(id);
  }

  private welcome(you: Peer, peers: readonly Peer[]): void {
    this.you = you;
    for (const peer of peers) {
      this.others.set(peer.id, peer);
    }
    this.handlers.peers?.(this.peers);
    this.startPinging();
  }

  private moved(message: Extract<ServerMessage, { type: "joined" | "left" }>): void {
    if (message.type === "joined") {
      this.others.set(message.peer.id, message.peer);
    } else {
      this.others.delete(message.id);
    }
    this.handlers.peers?.(this.peers);
  }

  private pong(sent: number, server: number): void {
    this.samples = [...this.samples, { sent, server, received: this.now() }].slice(-KEPT);
    const next = estimate(this.samples);
    if (next) {
      this.best = next;
      this.handlers.clock?.(next);
    }
  }

  private startPinging(): void {
    const timers = this.options.timers ?? intervals;
    let left = BURST;
    this.ping();
    const stopBurst = timers.every(BURST_MS, () => {
      left -= 1;
      if (left > 0) {
        this.ping();
        return;
      }
      stopBurst();
      this.stopPinging = timers.every(STEADY_MS, () => {
        this.ping();
      });
    });
    this.stopPinging = stopBurst;
  }
}

/** The address of a room on the site this page came from, or on `base` (an `https://` or `wss://` origin). */
export const roomUrl = (
  name: string,
  who: { readonly name: string; readonly role: string },
  base: string,
): string => {
  const url = new URL(`/rooms/${encodeURIComponent(name)}`, base);
  url.protocol = url.protocol === "http:" || url.protocol === "ws:" ? "ws:" : "wss:";
  url.searchParams.set("name", who.name);
  url.searchParams.set("role", who.role);
  return url.toString();
};
