// A World shared live between the people in a room. One party hosts (a room
// in packages/rooms does): it holds the World as the Codec authority
// (WorldRoom) and orders every edit.
// The others are guests: each joins from the host's snapshot with a Codec
// client, sends its edits as requests, and takes in what the host accepted.
// The transport is anything that relays a message to everyone, or to one, and
// says who sent it, such as a room in packages/rooms; the sender's ID comes
// from the transport, never from the message, so a guest cannot edit as
// someone else.
//
// Beside the document, `LiveState` shares what is live but not saved: where
// someone points, what they have selected, a piece mid-drag. Each value is
// the sender's own, the newest wins, and it is gone when they leave.
import { worldSchema } from "@canvas-ir/world-document";
import { SequenceAllocator, captureBootstrap, decodeRequest, joinClient } from "ml-collab-codec";
import type { ChangeBuilder, Client, Table } from "ml-collab-codec";
import { readReceipt, readTransition } from "./live-wire";
import { WorldRoom, worldSchemaRef } from "./world-room";
import type { RoomCheckpoint } from "./world-room";

/** What a store keeps of a hosted World: its authority state, without runs. */
export type LiveCheckpoint = RoomCheckpoint<never>;

/** Relays a message to everyone else, or to one peer by ID. */
export interface LiveChannel {
  send(data: unknown, to?: string): void;
}

/** What peers say about the shared World. */
export type WorldMessage =
  | { readonly kind: "world.join" }
  | { readonly kind: "world.bootstrap"; readonly bootstrap: unknown }
  | { readonly kind: "world.request"; readonly request: unknown }
  | { readonly kind: "world.transitions"; readonly transitions: readonly unknown[] }
  | { readonly kind: "world.receipt"; readonly receipt: unknown }
  | { readonly kind: "world.resync"; readonly reason: string };

function isMessage(data: unknown): data is WorldMessage {
  const kind = (data as { kind?: unknown } | null)?.kind;
  return typeof kind === "string" && kind.startsWith("world.");
}

/** Who edits, and where the World stands for them. */
interface Editor {
  readonly client: Client;
  /** Makes an edit; it shows at once and reaches the others once the host accepts it. */
  edit(write: (builder: ChangeBuilder) => void): void;
  undo(): void;
}

/** Who a peer is and how it talks to the room. */
interface Seat {
  readonly channel: LiveChannel;
  /** This peer's ID, as the transport names it to the others. */
  readonly actor: string;
  /** Called when the World changed for this peer. */
  readonly onChange?: () => void;
}

/** The host: the World's authority, and a participant like the others. */
export class LiveWorldHost implements Editor {
  readonly client: Client;

  readonly room: WorldRoom;

  private readonly channel: LiveChannel;

  private readonly actor: string;

  private readonly onChange: () => void;

  constructor(room: WorldRoom, seat: Seat) {
    this.room = room;
    this.channel = seat.channel;
    this.actor = seat.actor;
    this.onChange = seat.onChange ?? (() => undefined);
    this.client = room.join({ actor: seat.actor, replica: `live-${seat.actor}`, lastSeq: 0 });
  }

  /** Hosts a World from its source, as document `documentId`. */
  static open(world: { readonly id: string; readonly source: string }, seat: Seat): LiveWorldHost {
    return new LiveWorldHost(WorldRoom.open(world.id, world.source), seat);
  }

  /** Hosts a World again from what a store kept of it. */
  static restore(checkpoint: LiveCheckpoint, seat: Seat): LiveWorldHost {
    return new LiveWorldHost(WorldRoom.restore(checkpoint), seat);
  }

  /** What a store keeps to host this World again, with the last `retain` transitions for guests catching up. */
  checkpoint(retain = 64): LiveCheckpoint {
    return this.room.checkpoint<never>([], retain);
  }

  get table(): Table {
    return this.client.getSnapshot().table;
  }

  edit(write: (builder: ChangeBuilder) => void): void {
    this.client.transact(write);
    this.commit();
  }

  undo(): void {
    this.client.undo();
    this.commit();
  }

  /** A message from a peer, by the ID the transport gives. */
  receive(data: unknown, from: string): void {
    if (!isMessage(data)) {
      return;
    }
    if (data.kind === "world.join") {
      const bootstrap = captureBootstrap(this.room.authority, worldSchemaRef);
      this.channel.send({ kind: "world.bootstrap", bootstrap }, from);
    } else if (data.kind === "world.request") {
      this.decide(data.request, from);
    }
  }

  private commit(): void {
    const request = this.client.nextRequest();
    if (request) {
      this.decide(request, this.actor);
    }
  }

  private decide(raw: unknown, actor: string): void {
    const before = this.room.revision;
    let request;
    try {
      request = decodeRequest(raw);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.channel.send({ kind: "world.resync", reason }, actor);
      return;
    }
    const decision = this.room.submit(request, actor);
    const transitions = this.room.authority.transitionsSince(before) ?? [];
    if (transitions.length) {
      this.channel.send({ kind: "world.transitions", transitions });
    }
    if (actor === this.actor) {
      this.room.deliver(this.client, decision);
      this.commit();
    } else {
      this.room.deliver(this.client);
      this.answer(decision, actor);
    }
    this.onChange();
  }

  private answer(decision: ReturnType<WorldRoom["submit"]>, actor: string): void {
    if (decision.kind === "decided") {
      this.channel.send({ kind: "world.receipt", receipt: decision.receipt }, actor);
    } else {
      this.channel.send({ kind: "world.resync", reason: decision.reason }, actor);
    }
  }
}

/** A guest: joins from the host's snapshot and edits through it. */
export class LiveWorldGuest implements Editor {
  private joined: Client | null = null;

  private lastSeq = 0;

  private readonly channel: LiveChannel;

  private readonly actor: string;

  private readonly onChange: () => void;

  /** `host` is the host's ID, as the transport names it. */
  constructor(
    private readonly host: string,
    seat: Seat,
  ) {
    this.channel = seat.channel;
    this.actor = seat.actor;
    this.onChange = seat.onChange ?? (() => undefined);
  }

  /** Asks the host for the World. */
  start(): void {
    this.channel.send({ kind: "world.join" }, this.host);
  }

  get ready(): boolean {
    return this.joined !== null;
  }

  get client(): Client {
    if (!this.joined) {
      throw new Error("The World has not arrived from its host yet");
    }
    return this.joined;
  }

  get table(): Table {
    return this.client.getSnapshot().table;
  }

  edit(write: (builder: ChangeBuilder) => void): void {
    this.client.transact(write);
    this.flush();
    this.onChange();
  }

  undo(): void {
    this.client.undo();
    this.flush();
    this.onChange();
  }

  /** A message from a peer; only the host's are about the World. */
  receive(data: unknown, from: string): void {
    if (from !== this.host || !isMessage(data)) {
      return;
    }
    switch (data.kind) {
      case "world.bootstrap":
        this.join(data.bootstrap);
        break;
      case "world.transitions":
        this.take(data.transitions);
        break;
      case "world.receipt":
        this.settle(data.receipt);
        break;
      case "world.resync":
        this.start();
        return;
      default:
        return;
    }
    this.onChange();
  }

  private join(bootstrap: unknown): void {
    this.lastSeq = this.joined?.options.allocator.last ?? this.lastSeq;
    this.joined = joinClient({
      bootstrap,
      schema: worldSchema,
      allocator: SequenceAllocator.ephemeral(`live-${this.actor}`, this.lastSeq),
      actor: this.actor,
    });
  }

  private scope() {
    const { documentId, historyEpoch } = this.client.options;
    return { documentId, historyEpoch };
  }

  private take(transitions: readonly unknown[]): void {
    if (this.joined) {
      this.joined.receive(transitions.map((event) => readTransition(event, this.scope())));
    }
  }

  private settle(receipt: unknown): void {
    this.client.receive(readReceipt(receipt, this.scope()));
    this.flush();
  }

  private flush(): void {
    const request = this.client.nextRequest();
    if (request) {
      this.channel.send({ kind: "world.request", request }, this.host);
    }
  }
}

/** What is live but not saved, by peer and key, the newest value each. */
export class LiveState {
  private readonly values = new Map<string, Map<string, unknown>>();

  constructor(
    private readonly channel: LiveChannel,
    private readonly onChange: () => void = () => undefined,
  ) {}

  /** Shares one of this peer's own values, such as `selection`. */
  set(key: string, value: unknown): void {
    this.channel.send({ kind: "live", key, value });
  }

  receive(data: unknown, from: string): void {
    const { kind, key, value } = (data ?? {}) as { kind?: unknown; key?: unknown; value?: unknown };
    if (kind !== "live" || typeof key !== "string") {
      return;
    }
    const mine = this.values.get(from) ?? new Map<string, unknown>();
    mine.set(key, value);
    this.values.set(from, mine);
    this.onChange();
  }

  /** Someone left: their values go with them. */
  forget(peer: string): void {
    if (this.values.delete(peer)) {
      this.onChange();
    }
  }

  /** Each peer's value for `key`, by peer ID. */
  of(key: string): Map<string, unknown> {
    const found = new Map<string, unknown>();
    for (const [peer, values] of this.values) {
      if (values.has(key)) {
        found.set(peer, values.get(key));
      }
    }
    return found;
  }
}
