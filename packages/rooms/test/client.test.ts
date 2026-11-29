import { expect, test } from "bun:test";
import { RoomClient, roomUrl } from "../src/client";
import type { RoomSocket, SocketEvents } from "../src/client";

/** A socket whose sent messages are kept, and a server that answers by hand; timers run when told. */
const harness = () => {
  const sent: Record<string, unknown>[] = [];
  const events: { on: SocketEvents | null } = { on: null };
  const socket: RoomSocket = {
    send: (text) => sent.push(JSON.parse(text) as Record<string, unknown>),
    close: () => events.on?.closed(),
  };
  const connect = (_url: string, given: SocketEvents): RoomSocket => {
    events.on = given;
    return socket;
  };
  const timers: { period: number; run: () => void; on: boolean }[] = [];
  const clock = { now: 1000 };
  const tick = (period: number) => {
    for (const timer of timers.filter((entry) => entry.on && entry.period === period)) {
      timer.run();
    }
  };
  const every = (period: number, run: () => void) => {
    const timer = { period, run, on: true };
    timers.push(timer);
    return () => {
      timer.on = false;
    };
  };
  const deliver = (message: unknown) => events.on?.message(JSON.stringify(message));
  return { sent, connect, clock, tick, deliver, every };
};

const left = { id: "a1", name: "Left", role: "camera" };

const right = { id: "b2", name: "Right", role: "camera" };

test("room client: welcomed, it keeps who is there and follows joins and leaves", () => {
  const h = harness();
  const seen: string[][] = [];
  const client = new RoomClient(
    "ws://x/rooms/r",
    { peers: (peers) => seen.push(peers.map((peer) => peer.id)) },
    { connect: h.connect, now: () => h.clock.now, timers: { every: h.every } },
  );
  h.deliver({ type: "welcome", you: left, peers: [right], server: 0 });
  h.deliver({ type: "joined", peer: { id: "c3", name: "c3", role: "viewer" } });
  h.deliver({ type: "left", id: "b2" });
  expect(client.you).toEqual(left);
  expect(seen).toEqual([["b2"], ["b2", "c3"], ["c3"]]);
});

test("room client: it pings in a burst, then steadily, and knows the server's clock from the pongs", () => {
  const h = harness();
  const client = new RoomClient(
    "ws://x/rooms/r",
    {},
    { connect: h.connect, now: () => h.clock.now, timers: { every: h.every } },
  );
  expect(client.serverNow()).toBeNull();
  h.deliver({ type: "welcome", you: left, peers: [], server: 0 });
  for (let k = 0; k < 10; k++) {
    h.tick(120);
  }
  expect(h.sent.filter((message) => message.type === "ping")).toHaveLength(8);
  h.tick(4000);
  expect(h.sent.filter((message) => message.type === "ping")).toHaveLength(9);
  // The server is 5 s ahead; the pong took 20 ms there and back.
  h.clock.now = 1020;
  h.deliver({ type: "pong", sent: 1000, server: 6010 });
  expect(client.clock).toEqual({ offset: 5000, roundTrip: 20 });
  expect(client.serverNow()).toBe(6020);
  expect(client.localAt(7000)).toBe(2000);
});

test("room client: messages from others name their sender, and sends go to all or one", () => {
  const h = harness();
  const got: unknown[] = [];
  const client = new RoomClient(
    "ws://x/rooms/r",
    { message: (data, from, server) => got.push([data, from?.name, server]) },
    { connect: h.connect, now: () => h.clock.now, timers: { every: h.every } },
  );
  h.deliver({ type: "welcome", you: left, peers: [right], server: 0 });
  h.deliver({ type: "message", from: "b2", data: { go: 1 }, server: 50 });
  client.send({ go: 2 });
  client.send({ go: 3 }, "b2");
  expect(got).toEqual([[{ go: 1 }, "Right", 50]]);
  expect(h.sent.slice(-2)).toEqual([
    { type: "send", data: { go: 2 } },
    { type: "send", data: { go: 3 }, to: "b2" },
  ]);
});

test("room client: a room's address is on the page's site over ws or wss", () => {
  const who = { name: "Left cam", role: "camera" };
  expect(roomUrl("studio", who, "https://example.org/motion.html")).toBe(
    "wss://example.org/rooms/studio?name=Left+cam&role=camera",
  );
  expect(roomUrl("a b", who, "http://localhost:8787/")).toBe(
    "ws://localhost:8787/rooms/a%20b?name=Left+cam&role=camera",
  );
});
