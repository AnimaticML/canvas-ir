// Poses shared in a room: each camera sends the body its own solver sees, a few times a second, and draws one body
// fused from its own and everyone else's (fuseBodies in packages/motion). Each other camera's turn from this one is
// learned while both see the shoulders; until then its body is kept aside.
import { ViewAlignment, fuseBodies, turnBody } from "@canvas-ir/motion";
import type { Body } from "@canvas-ir/motion";

/** At most this often a body is sent, and a body older than this is no longer drawn, in ms. */
const SEND_EVERY = 66;

const STALE = 1500;

const round = (_key: string, value: unknown): unknown =>
  typeof value === "number" ? Math.round(value * 1e4) / 1e4 : value;

const isShared = (data: unknown): data is { kind: "body"; body: Body } =>
  typeof data === "object" &&
  data !== null &&
  "kind" in data &&
  data.kind === "body" &&
  "body" in data &&
  typeof data.body === "object" &&
  data.body !== null;

interface Remote {
  body: Body;
  at: number;
  readonly alignment: ViewAlignment;
}

export class RoomBodies {
  private readonly remotes = new Map<string, Remote>();

  private lastSent = -Infinity;

  /** This camera's last body and when, to line a body that arrives up against. */
  private local: { body: Body; at: number } | null = null;

  constructor(private readonly send: (data: unknown) => void) {}

  /** Sends this camera's own body, no more often than SEND_EVERY. */
  share(body: Body | null): void {
    const now = performance.now();
    if (!body?.seen || now - this.lastSent < SEND_EVERY) {
      return;
    }
    this.lastSent = now;
    // Rotations are worked out again from the bones when it arrives.
    const kept = { ...body, rotations: undefined, local: undefined };
    this.send(JSON.parse(JSON.stringify({ kind: "body", body: kept }, round)));
  }

  /** Takes a message from a peer; true when it was a body. */
  receive(peer: string, data: unknown): boolean {
    if (!isShared(data)) {
      return false;
    }
    const now = performance.now();
    const remote = this.remotes.get(peer) ?? {
      body: data.body,
      at: now,
      alignment: new ViewAlignment(),
    };
    remote.body = data.body;
    remote.at = now;
    this.remotes.set(peer, remote);
    if (this.local && now - this.local.at < STALE) {
      remote.alignment.update(this.local.body, data.body);
    }
    return true;
  }

  /** Drops what is kept of peers no longer in the room. */
  keep(peers: readonly string[]): void {
    for (const peer of this.remotes.keys()) {
      if (!peers.includes(peer)) {
        this.remotes.delete(peer);
      }
    }
  }

  private fresh(): Remote[] {
    const now = performance.now();
    return [...this.remotes.values()].filter((remote) => now - remote.at < STALE);
  }

  /** This camera's body fused with every other camera's that is fresh and whose turn is known. */
  fuse(local: Body | null): Body | null {
    if (!local) {
      return local;
    }
    this.local = { body: local, at: performance.now() };
    const turned = this.fresh().flatMap((remote) => {
      const yaw = remote.alignment.yaw;
      return yaw === null ? [] : [turnBody(remote.body, yaw)];
    });
    return turned.length ? fuseBodies(local, turned) : local;
  }

  /** How many other cameras' poses are coming in, and how many of those are lined up with this one. */
  get status(): { readonly incoming: number; readonly aligned: number } {
    const fresh = this.fresh();
    return {
      incoming: fresh.length,
      aligned: fresh.filter((remote) => remote.alignment.yaw !== null).length,
    };
  }
}
