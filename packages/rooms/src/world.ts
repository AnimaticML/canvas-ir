// The World a room holds. The first person to share one opens it here; from
// then on the room is its host (LiveWorldHost, the Codec authority): it orders
// every edit, answers everyone as the peer `ROOM`, and keeps a checkpoint in
// its storage after each change, so the World outlives whoever opened it and
// the room sleeping. Pure apart from the store, so tests can stand in for it.
import { LiveWorldHost } from "@canvas-ir/world-example/live";
import type { LiveCheckpoint } from "@canvas-ir/world-example/live";
import { ROOM } from "./protocol";
import type { Outgoing, Peer } from "./protocol";

/** Where the room keeps its World between messages. */
export interface WorldStore {
  load(): Promise<LiveCheckpoint | undefined>;
  save(checkpoint: LiveCheckpoint): Promise<void>;
}

/** The most a World's source may be when it is opened, and its checkpoint when it is kept. */
export const WORLD_LIMIT = 1_000_000;

interface Opening {
  readonly id: string;
  readonly source: string;
}

function openingOf(data: unknown): Opening | null {
  const world = (data as { world?: { id?: unknown; source?: unknown } } | null)?.world;
  const { id, source } = world ?? {};
  return typeof id === "string" && id && typeof source === "string" ? { id, source } : null;
}

function kindOf(data: unknown): unknown {
  return (data as { kind?: unknown } | null)?.kind;
}

export class RoomWorld {
  private host: LiveWorldHost | null = null;

  private loaded = false;

  private outgoing: Outgoing[] = [];

  /** Who hears the World now, and the server's clock now: set for each message. */
  private audience: readonly Peer[] = [];

  private now = 0;

  constructor(private readonly store: WorldStore) {}

  /** Whether the room holds a World. */
  get holds(): boolean {
    return this.host !== null;
  }

  /**
   * Answers a World message from `from`, with everyone in the room (`from`
   * included) in `peers`. Returns what to deliver to whom.
   */
  async handle(
    from: Peer,
    data: unknown,
    room: { peers: readonly Peer[]; now: number },
  ): Promise<Outgoing[]> {
    this.audience = room.peers;
    this.now = room.now;
    this.outgoing = [];
    await this.load();
    const before = this.host?.room.revision;
    const kind = kindOf(data);
    if (kind === "world.open") {
      this.open(from, openingOf(data));
    } else if (!this.host) {
      this.tell(from.id, { kind: "world.empty" });
    } else if (kind === "world.join" || kind === "world.request") {
      this.host.receive(data, from.id);
    }
    if (this.host && this.host.room.revision !== before) {
      await this.keep();
    }
    return this.outgoing;
  }

  private open(from: Peer, opening: Opening | null): void {
    if (!this.host) {
      if (!opening || opening.source.length > WORLD_LIMIT) {
        this.tell(from.id, { kind: "world.error", reason: "Not a World the room can open" });
        return;
      }
      try {
        this.host = LiveWorldHost.open(opening, this.seat());
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        this.tell(from.id, { kind: "world.error", reason });
        return;
      }
    }
    this.host.receive({ kind: "world.join" }, from.id);
  }

  private seat() {
    return {
      channel: {
        send: (data: unknown, to?: string) => {
          if (to === undefined) {
            for (const peer of this.audience) {
              this.tell(peer.id, data);
            }
          } else {
            this.tell(to, data);
          }
        },
      },
      actor: ROOM.id,
    };
  }

  private tell(to: string, data: unknown): void {
    this.outgoing.push({
      to,
      message: { type: "message", from: ROOM.id, data, server: this.now },
    });
  }

  private async load(): Promise<void> {
    if (this.loaded) {
      return;
    }
    this.loaded = true;
    const kept = await this.store.load();
    if (kept) {
      this.host = LiveWorldHost.restore(kept, this.seat());
    }
  }

  private async keep(): Promise<void> {
    if (!this.host) {
      return;
    }
    const checkpoint = this.host.checkpoint();
    if (JSON.stringify(checkpoint).length > WORLD_LIMIT) {
      for (const peer of this.audience) {
        this.tell(peer.id, {
          kind: "world.error",
          reason: "The World is now too large for the room to keep",
        });
      }
      return;
    }
    await this.store.save(checkpoint);
  }
}
