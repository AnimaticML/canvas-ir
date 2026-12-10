import { expect, test } from "bun:test";
import { moveEntity, projectWorld } from "@canvas-ir/world-document";
import { LiveWorldGuest } from "@canvas-ir/world-example/live";
import type { LiveCheckpoint } from "@canvas-ir/world-example/live";
import type { Table } from "ml-collab-codec";
import { ROOM } from "../src/protocol";
import type { Outgoing, Peer } from "../src/protocol";
import { RoomWorld, WORLD_LIMIT } from "../src/world";

const interview = await Bun.file(
  new URL(import.meta.resolve("@canvas-ir/world-document/interview.world")),
).text();

const opening = { kind: "world.open", world: { id: "interview", source: interview } };

const alice: Peer = { id: "a1", name: "Alice", role: "world" };

const bob: Peer = { id: "b2", name: "Bob", role: "world" };

/** A store as the Durable Object's: values go through structured cloning. */
class Store {
  kept: LiveCheckpoint | undefined;

  saves = 0;

  load(): Promise<LiveCheckpoint | undefined> {
    return Promise.resolve(this.kept && structuredClone(this.kept));
  }

  save(checkpoint: LiveCheckpoint): Promise<void> {
    this.kept = structuredClone(checkpoint);
    this.saves += 1;
    return Promise.resolve();
  }
}

/** The room and its people: each guest's World messages go to the room, the room's answers come back as JSON. */
class Room {
  readonly guests = new Map<string, LiveWorldGuest>();

  private pending: { from: Peer; data: unknown }[] = [];

  constructor(public world: RoomWorld) {}

  enter(peer: Peer): LiveWorldGuest {
    const guest = new LiveWorldGuest(ROOM.id, {
      channel: {
        send: (data) => {
          this.pending.push({ from: peer, data: JSON.parse(JSON.stringify(data)) as unknown });
        },
      },
      actor: peer.id,
    });
    this.guests.set(peer.id, guest);
    return guest;
  }

  say(from: Peer, data: unknown): void {
    this.pending.push({ from, data });
  }

  async settle(): Promise<Outgoing[]> {
    const heard: Outgoing[] = [];
    for (let next = this.pending.shift(); next; next = this.pending.shift()) {
      const peers = [...this.guests.keys()].map((id) => ({ id, name: id, role: "world" }));
      const out = await this.world.handle(next.from, next.data, { peers, now: 7 });
      heard.push(...out);
      this.hear(out);
    }
    return heard;
  }

  private hear(out: readonly Outgoing[]): void {
    for (const { to, message } of out) {
      if (message.type === "message") {
        this.guests.get(to)?.receive(JSON.parse(JSON.stringify(message.data)), message.from);
      }
    }
  }
}

function placed(table: Table, id: string) {
  const world = projectWorld(table);
  if (!world.ok) {
    throw new Error("Expected a World");
  }
  return world.value.entities.get(id)?.position;
}

async function opened() {
  const store = new Store();
  const room = new Room(new RoomWorld(store));
  const first = room.enter(alice);
  room.say(alice, opening);
  await room.settle();
  return { store, room, first };
}

test("the first to share opens the World in the room, which keeps it at once", async () => {
  const { store, room, first } = await opened();
  expect(room.world.holds).toBe(true);
  expect(first.ready).toBe(true);
  expect(placed(first.table, "guest")).toBeDefined();
  expect(store.saves).toBe(1);
});

test("whoever shares next gets the room's World, not their own", async () => {
  const { room, first } = await opened();
  first.edit((builder) => {
    moveEntity(builder, "guest", { x: 2, y: 1.2 });
  });
  await room.settle();
  const second = room.enter(bob);
  room.say(bob, { kind: "world.open", world: { id: "other", source: "not a world" } });
  const heard = await room.settle();
  expect(heard.every(({ message }) => message.type === "message" && message.from === ROOM.id)).toBe(
    true,
  );
  expect(placed(second.table, "guest")).toEqual({ x: 2, y: 1.2 });
});

test("an edit reaches everyone through the room, and the room keeps it", async () => {
  const { store, room, first } = await opened();
  const second = room.enter(bob);
  room.say(bob, { kind: "world.join" });
  await room.settle();
  second.edit((builder) => {
    moveEntity(builder, "guest", { x: -1, y: 0.5 });
  });
  await room.settle();
  expect(placed(first.table, "guest")).toEqual({ x: -1, y: 0.5 });
  expect(second.client.getStatus().confirmedRevision).toBe(1);
  expect(store.saves).toBe(2);
});

test("the World outlives the room sleeping: a new room object restores it from the store", async () => {
  const { store, room, first } = await opened();
  first.edit((builder) => {
    moveEntity(builder, "guest", { x: 3, y: 1 });
  });
  await room.settle();
  const woken = new Room(new RoomWorld(store));
  const back = woken.enter(bob);
  woken.say(bob, { kind: "world.join" });
  await woken.settle();
  expect(woken.world.holds).toBe(true);
  expect(placed(back.table, "guest")).toEqual({ x: 3, y: 1 });
  back.edit((builder) => {
    moveEntity(builder, "guest", { x: 4, y: 1 });
  });
  await woken.settle();
  expect(back.client.getStatus().confirmedRevision).toBe(2);
});

test("a room with no World says so, and refuses one it cannot open", async () => {
  const room = new Room(new RoomWorld(new Store()));
  room.enter(alice);
  room.say(alice, { kind: "world.join" });
  room.say(alice, { kind: "world.open", world: { id: "x", source: "x".repeat(WORLD_LIMIT + 1) } });
  room.say(alice, { kind: "world.open", world: { id: "x", source: "not a world" } });
  const said = (await room.settle()).map(({ message }) =>
    message.type === "message" ? (message.data as { kind: string }).kind : message.type,
  );
  expect(said).toEqual(["world.empty", "world.error", "world.error"]);
  expect(room.world.holds).toBe(false);
});

test("an edit is someone's by the socket it came on, whatever the request says", async () => {
  const { room, first } = await opened();
  first.edit((builder) => {
    moveEntity(builder, "guest", { x: 1, y: 1 });
  });
  const request = first.client.nextRequest();
  room.say(bob, { kind: "world.request", request });
  const heard = await room.settle();
  const toBob = heard.filter(({ to }) => to === bob.id).map(({ message }) => message);
  expect(
    toBob.some(
      (message) =>
        message.type === "message" && (message.data as { kind: string }).kind === "world.resync",
    ),
  ).toBe(true);
});
