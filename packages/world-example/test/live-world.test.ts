import { expect, test } from "bun:test";
import { moveEntity, projectWorld } from "@canvas-ir/world-document";
import type { Table } from "ml-collab-codec";
import { LiveState, LiveWorldGuest, LiveWorldHost } from "../src/live-world";
import type { LiveChannel } from "../src/live-world";
import { readReceipt, readTransition } from "../src/live-wire";

const interview = await Bun.file(
  new URL(import.meta.resolve("@canvas-ir/world-document/interview.world")),
).text();

interface Peer {
  receive(data: unknown, from: string): void;
}

/** A room as packages/rooms relays it: JSON over the wire, the sender named by the relay, delivered in order. */
class Relay {
  readonly peers = new Map<string, Peer>();

  private readonly queue: { to: string; from: string; text: string }[] = [];

  channel(from: string): LiveChannel {
    return {
      send: (data, to) => {
        const text = JSON.stringify(data);
        for (const id of to === undefined ? this.peers.keys() : [to]) {
          if (id !== from) {
            this.queue.push({ to: id, from, text });
          }
        }
      },
    };
  }

  flush(): void {
    for (let message = this.queue.shift(); message; message = this.queue.shift()) {
      this.peers.get(message.to)?.receive(JSON.parse(message.text), message.from);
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

function meeting() {
  const relay = new Relay();
  const host = LiveWorldHost.open(
    { id: "interview", source: interview },
    { channel: relay.channel("h"), actor: "h" },
  );
  const first = new LiveWorldGuest("h", { channel: relay.channel("a"), actor: "a" });
  const second = new LiveWorldGuest("h", { channel: relay.channel("b"), actor: "b" });
  relay.peers.set("h", host).set("a", first).set("b", second);
  first.start();
  second.start();
  relay.flush();
  return { relay, host, first, second };
}

test("a guest's edit reaches the host and every other guest", () => {
  const { relay, host, first, second } = meeting();
  first.edit((builder) => {
    moveEntity(builder, "guest", { x: 2, y: 1.2 });
  });
  expect(placed(first.table, "guest")).toEqual({ x: 2, y: 1.2 });
  relay.flush();
  for (const peer of [host, second]) {
    expect(placed(peer.table, "guest")).toEqual({ x: 2, y: 1.2 });
  }
  expect(first.client.getStatus().confirmedRevision).toBe(1);
  expect(second.client.getStatus().confirmedRevision).toBe(1);
});

test("edits made at once by the host and two guests end the same everywhere", () => {
  const { relay, host, first, second } = meeting();
  first.edit((builder) => {
    moveEntity(builder, "guest", { x: 3, y: 1 });
  });
  second.edit((builder) => {
    moveEntity(builder, "host", { x: -3, y: 1 });
  });
  host.edit((builder) => {
    moveEntity(builder, "table", { x: 0.5, y: 0 });
  });
  relay.flush();
  const tables = [host.table, first.table, second.table];
  for (const table of tables) {
    expect([placed(table, "guest"), placed(table, "host"), placed(table, "table")]).toEqual([
      { x: 3, y: 1 },
      { x: -3, y: 1 },
      { x: 0.5, y: 0 },
    ]);
  }
  expect(second.client.getStatus().confirmedRevision).toBe(3);
});

test("a guest's undo goes through the host too", () => {
  const { relay, host, first } = meeting();
  first.edit((builder) => {
    moveEntity(builder, "guest", { x: 4, y: 1.2 });
  });
  relay.flush();
  first.undo();
  relay.flush();
  expect(placed(host.table, "guest")).toEqual({ x: 1, y: 1.2 });
});

test("the host names who edited by the relay, and a guest hears the World only from the host", () => {
  const { relay, host, first, second } = meeting();
  const transitions: unknown[] = [];
  relay.peers.set("spy", { receive: (data) => transitions.push(data) });
  second.edit((builder) => {
    moveEntity(builder, "guest", { x: 5, y: 1.2 });
  });
  relay.flush();
  expect(transitions).toContainEqual(
    expect.objectContaining({
      kind: "world.transitions",
      transitions: [expect.objectContaining({ actor: "b" })],
    }),
  );
  // A guest replaying the host's transition as a later one is not heard: only the host speaks for the World.
  const [heard] = transitions as { transitions: { revision: number }[] }[];
  const replayed = heard?.transitions.map((event) => ({ ...event, revision: 2 }));
  relay.channel("b").send({ kind: "world.transitions", transitions: replayed }, "a");
  relay.flush();
  expect(first.client.getStatus().confirmedRevision).toBe(1);
  expect(host.room.revision).toBe(1);
});

test("transitions and receipts that are malformed or for another document are refused", () => {
  const scope = { documentId: "interview", historyEpoch: "epoch-1" };
  const good = {
    type: "transition",
    ...scope,
    revision: 1,
    request: { replica: "live-a", seq: 1 },
    actor: "a",
    meta: {},
    changes: [],
  };
  expect(readTransition(good, scope).revision).toBe(1);
  expect(() => readTransition({ ...good, documentId: "other" }, scope)).toThrow("another document");
  expect(() => readTransition({ ...good, revision: 0 }, scope)).toThrow("revision");
  expect(() => readTransition({ ...good, changes: [{ op: "nonsense" }] }, scope)).toThrow();
  const receipt = { type: "receipt", ...scope, request: good.request, evaluatedRevision: 0 };
  expect(readReceipt({ ...receipt, outcome: "rejected" }, scope).outcome).toBe("rejected");
  expect(() => readReceipt({ ...receipt, outcome: "applied" }, scope)).toThrow("revision");
  expect(() => readReceipt({ ...receipt, outcome: "maybe" }, scope)).toThrow("applied");
});

test("live state is each peer's own, newest first, and leaves with them", () => {
  const relay = new Relay();
  const mine = new LiveState(relay.channel("a"));
  const theirs = new LiveState(relay.channel("b"));
  relay.peers.set("a", mine).set("b", theirs);
  mine.set("selection", "guest");
  mine.set("selection", "host");
  theirs.set("pointer", { x: 1, y: 2 });
  relay.flush();
  expect(theirs.of("selection")).toEqual(new Map([["a", "host"]]));
  expect(mine.of("pointer")).toEqual(new Map([["b", { x: 1, y: 2 }]]));
  theirs.forget("a");
  expect(theirs.of("selection").size).toBe(0);
});
