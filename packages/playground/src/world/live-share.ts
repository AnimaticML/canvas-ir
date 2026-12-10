// Sharing the World editor's document live, in a room (packages/rooms). The
// first person in the room hosts the World (LiveWorldHost) from what they have
// open; whoever joins later edits the host's World (LiveWorldGuest). Each
// person's selection is shared as live state, not saved. When the host leaves,
// everyone keeps the World as it was and can share it again.
import { RoomClient, roomUrl } from "@canvas-ir/rooms";
import type { Peer, RoomHandlers } from "@canvas-ir/rooms";
import { LiveState, LiveWorldGuest, LiveWorldHost } from "@canvas-ir/world-example/live";
import type { LiveChannel } from "@canvas-ir/world-example/live";
import type { ChangeBuilder, Table } from "ml-collab-codec";
import { element } from "./controls";

const HOST = "world-host";

const GUEST = "world";

/** What the editor gives the share. */
export interface ShareHooks {
  /** The open World's ID and source, for hosting it. */
  open(): { readonly id: string; readonly source: string };
  /** The shared World changed. */
  shared(table: Table): void;
  /** Says who is in the room and what they have selected. */
  status(text: string): void;
  /** Sharing ended without this person leaving: the host left, or the room closed. */
  ended(): void;
}

/** Opens a room; tests pass their own. */
export type Connect = (
  url: string,
  handlers: RoomHandlers,
) => Pick<RoomClient, "send" | "leave" | "you" | "peers">;

const browserConnect: Connect = (url, handlers) => new RoomClient(url, handlers);

type World = LiveWorldHost | LiveWorldGuest;

export class LiveShare {
  private client: ReturnType<Connect> | null = null;

  private world: World | null = null;

  private presence: LiveState | null = null;

  private room = "";

  private role = GUEST;

  private channel: LiveChannel = { send: () => undefined };

  private readonly name = `Editor ${String(Math.floor(Math.random() * 900) + 100)}`;

  constructor(
    private readonly hooks: ShareHooks,
    private readonly connect: Connect = browserConnect,
    private readonly base: string = new URLSearchParams(location.search).get("rooms") ??
      location.href,
  ) {}

  /** Whether edits go through the room. */
  get active(): boolean {
    return this.world !== null && (!(this.world instanceof LiveWorldGuest) || this.world.ready);
  }

  join(room: string): void {
    this.leave();
    this.room = room;
    this.open(GUEST);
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

  private open(role: string): void {
    this.role = role;
    const channel: LiveChannel = {
      send: (data, to) => {
        this.client?.send(data, to);
      },
    };
    this.channel = channel;
    this.presence = new LiveState(channel, () => {
      this.show();
    });
    const client = this.connect(roomUrl(this.room, { name: this.name, role }, this.base), {
      peers: (peers) => {
        this.met(peers);
      },
      message: (data, from) => {
        if (from) {
          this.world?.receive(data, from.id);
          this.presence?.receive(data, from.id);
        }
      },
      closed: () => {
        if (this.client === client) {
          this.leave();
          this.hooks.ended();
          this.hooks.status(`Left ${this.room}`);
        }
      },
    });
    this.client = client;
  }

  /** Who is here: on arriving, host or join whoever hosts; later, notice the host leaving. */
  private met(peers: readonly Peer[]): void {
    const you = this.client?.you;
    if (!you) {
      return;
    }
    const host = peers.find((peer) => peer.role === HOST);
    if (this.world === null) {
      this.begin(host, you.id);
    } else if (this.world instanceof LiveWorldGuest && !host) {
      this.hostLeft();
      return;
    }
    this.forgetGone(peers);
    this.show();
  }

  private hostLeft(): void {
    this.leave();
    this.hooks.ended();
    this.hooks.status(
      `The host left ${this.room}. Your World stays as it was; share it again to host it.`,
    );
  }

  private forgetGone(peers: readonly Peer[]): void {
    for (const id of this.presence?.of("selection").keys() ?? []) {
      if (!peers.some((peer) => peer.id === id)) {
        this.presence?.forget(id);
      }
    }
  }

  private begin(host: Peer | undefined, you: string): void {
    const seat = {
      channel: this.channel,
      actor: you,
      onChange: () => {
        this.changed();
      },
    };
    if (host) {
      const guest = new LiveWorldGuest(host.id, seat);
      this.world = guest;
      guest.start();
    } else if (this.role === GUEST) {
      // No one hosts yet: come back as the host.
      this.client?.leave();
      this.open(HOST);
    } else {
      this.world = LiveWorldHost.open(this.hooks.open(), seat);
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
    const what = this.world instanceof LiveWorldHost ? "Hosting" : "Editing live in";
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
