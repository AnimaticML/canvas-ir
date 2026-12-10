// Sharing the World editor's document live, in a room (packages/rooms). The
// room holds the World (its Durable Object is the Codec authority): the first
// person to share offers what they have open, and everyone, them included,
// edits the room's World (LiveWorldGuest). It stays in the room when people
// leave. Each person's selection is shared as live state, not saved.
import { ROOM, RoomClient, roomUrl } from "@canvas-ir/rooms";
import type { Peer, RoomHandlers } from "@canvas-ir/rooms";
import { LiveState, LiveWorldGuest } from "@canvas-ir/world-example/live";
import type { LiveChannel } from "@canvas-ir/world-example/live";
import type { ChangeBuilder, Table } from "ml-collab-codec";
import { element } from "./controls";

const ROLE = "world";

/** What the editor gives the share. */
export interface ShareHooks {
  /** The open World's ID and source, for the room to hold if it holds none yet. */
  open(): { readonly id: string; readonly source: string };
  /** The shared World changed. */
  shared(table: Table): void;
  /** Says who is in the room and what they have selected. */
  status(text: string): void;
  /** Sharing ended without this person leaving: the room closed or refused the World. */
  ended(): void;
}

/** Opens a room; tests pass their own. */
export type Connect = (
  url: string,
  handlers: RoomHandlers,
) => Pick<RoomClient, "send" | "world" | "leave" | "you" | "peers">;

const browserConnect: Connect = (url, handlers) => new RoomClient(url, handlers);

/** What the room says when it cannot give a World. */
function refusal(data: unknown): string | null {
  const { kind, reason } = (data ?? {}) as { kind?: unknown; reason?: unknown };
  if (kind === "world.error") {
    return typeof reason === "string" ? reason : "The room refused the World";
  }
  return kind === "world.empty" ? "The room holds no World" : null;
}

export class LiveShare {
  private client: ReturnType<Connect> | null = null;

  private world: LiveWorldGuest | null = null;

  private presence: LiveState | null = null;

  private room = "";

  private readonly name = `Editor ${String(Math.floor(Math.random() * 900) + 100)}`;

  constructor(
    private readonly hooks: ShareHooks,
    private readonly connect: Connect = browserConnect,
    private readonly base: string = new URLSearchParams(location.search).get("rooms") ??
      location.href,
  ) {}

  /** Whether edits go through the room. */
  get active(): boolean {
    return this.world?.ready ?? false;
  }

  join(room: string): void {
    this.leave();
    this.room = room;
    const channel: LiveChannel = {
      send: (data, to) => {
        if (to === ROOM.id) {
          this.client?.world(data);
        } else {
          this.client?.send(data, to);
        }
      },
    };
    this.presence = new LiveState(channel, () => {
      this.show();
    });
    const client = this.connect(roomUrl(room, { name: this.name, role: ROLE }, this.base), {
      peers: (peers) => {
        this.met(peers, channel);
      },
      message: (data, from) => {
        this.heard(data, from);
      },
      closed: () => {
        if (this.client === client) {
          this.end(`Left ${this.room}`);
        }
      },
    });
    this.client = client;
  }

  leave(): void {
    this.client?.leave();
    this.client = null;
    this.world = null;
    this.presence = null;
  }

  edit(write: (builder: ChangeBuilder) => void): void {
    this.world?.edit(write);
    this.changed();
  }

  undo(): void {
    this.world?.undo();
    this.changed();
  }

  /** Shares what this person has selected. */
  select(id: string): void {
    this.presence?.set("selection", id);
  }

  private heard(data: unknown, from: Peer | undefined): void {
    if (from?.id === ROOM.id) {
      const refused = refusal(data);
      if (refused) {
        this.end(`${refused}. Your World stays as it was.`);
        return;
      }
      this.world?.receive(data, from.id);
    } else if (from) {
      this.presence?.receive(data, from.id);
    }
  }

  /** Who is here: on arriving, ask the room for its World (offering this one); later, forget who left. */
  private met(peers: readonly Peer[], channel: LiveChannel): void {
    const you = this.client?.you;
    if (!you) {
      return;
    }
    if (this.world === null) {
      this.world = new LiveWorldGuest(ROOM.id, {
        channel,
        actor: you.id,
        onChange: () => {
          this.changed();
        },
      });
      this.client?.world({ kind: "world.open", world: this.hooks.open() });
    }
    this.forgetGone(peers);
    this.show();
  }

  private end(status: string): void {
    this.leave();
    this.hooks.ended();
    this.hooks.status(status);
  }

  private forgetGone(peers: readonly Peer[]): void {
    for (const id of this.presence?.of("selection").keys() ?? []) {
      if (!peers.some((peer) => peer.id === id)) {
        this.presence?.forget(id);
      }
    }
  }

  private changed(): void {
    if (this.world && this.active) {
      this.hooks.shared(this.world.table);
    }
    this.show();
  }

  private show(): void {
    const peers = this.client?.peers ?? [];
    const selections = this.presence?.of("selection") ?? new Map<string, unknown>();
    const others = peers.map((peer) => {
      const selected = selections.get(peer.id);
      return typeof selected === "string" && selected ? `${peer.name} (on ${selected})` : peer.name;
    });
    const what = this.active ? "Editing live in" : "Joining";
    this.hooks.status(
      `${what} ${this.room} as ${this.name}${others.length ? ` with ${others.join(", ")}` : ", alone so far"}`,
    );
  }
}

/** The Room field and its Share live / Leave button. */
export function wireLiveControls(live: LiveShare, notice: (message: string) => void): void {
  const join = element("live-join", HTMLButtonElement);
  const status = element("live-status", HTMLParagraphElement);
  element("live", HTMLFormElement).addEventListener("submit", (event) => {
    event.preventDefault();
    if (join.textContent === "Leave") {
      live.leave();
      join.textContent = "Share live";
      status.textContent = "";
      return;
    }
    const room = element("live-room", HTMLInputElement).value.trim();
    if (!/^[\w-]{1,64}$/.test(room)) {
      notice("Room: letters, digits, - and _ only");
      return;
    }
    live.join(room);
    join.textContent = "Leave";
  });
}
