import { expect, test } from "bun:test";
import { arrive, leave, parse, peerOf, respond, ROOM_NAME } from "../src/protocol";

const cam = { id: "a1", name: "Left", role: "camera" };

const other = { id: "b2", name: "Right", role: "camera" };

const viewer = { id: "c3", name: "c3", role: "viewer" };

test("rooms: a peer is named from the address, with its id and viewer by default", () => {
  expect(peerOf(new URLSearchParams("name=Left&role=camera"), "a1")).toEqual(cam);
  expect(peerOf(new URLSearchParams("name=%20%20"), "c3")).toEqual(viewer);
  expect(peerOf(new URLSearchParams(`name=${"x".repeat(99)}`), "z").name).toHaveLength(40);
});

test("rooms: only /rooms/<name> is a room", () => {
  expect(ROOM_NAME.exec("/rooms/studio-1")?.[1]).toBe("studio-1");
  expect(ROOM_NAME.exec("/rooms/a/b")).toBeNull();
  expect(ROOM_NAME.exec("/rooms/")).toBeNull();
  expect(ROOM_NAME.exec("/motion.html")).toBeNull();
});

test("rooms: messages the room does not know are refused", () => {
  expect(parse("not json")).toBeNull();
  expect(parse("[]")).toBeNull();
  expect(parse('{"type":"ping"}')).toBeNull();
  expect(parse('{"type":"send"}')).toBeNull();
  expect(parse('{"type":"ping","sent":5}')).toEqual({ type: "ping", sent: 5 });
  expect(parse('{"type":"send","data":1,"to":"b2"}')).toEqual({ type: "send", data: 1, to: "b2" });
});

test("rooms: arriving welcomes the newcomer with who is there and tells the others; leaving tells the rest", () => {
  expect(arrive([other], cam, 10)).toEqual([
    { to: "a1", message: { type: "welcome", you: cam, peers: [other], server: 10 } },
    { to: "b2", message: { type: "joined", peer: cam } },
  ]);
  expect(leave([other, viewer], "a1")).toEqual([
    { to: "b2", message: { type: "left", id: "a1" } },
    { to: "c3", message: { type: "left", id: "a1" } },
  ]);
});

test("rooms: a ping is answered with the server's time, and a send goes to everyone else or to one", () => {
  const room = { others: [other, viewer], now: 99 };
  expect(respond(room, cam, '{"type":"ping","sent":3}')).toEqual([
    { to: "a1", message: { type: "pong", sent: 3, server: 99 } },
  ]);
  const relayed = { type: "message", from: "a1", data: { frame: 7 }, server: 99 } as const;
  expect(respond(room, cam, '{"type":"send","data":{"frame":7}}')).toEqual([
    { to: "b2", message: relayed },
    { to: "c3", message: relayed },
  ]);
  expect(respond(room, cam, '{"type":"send","data":{"frame":7},"to":"c3"}')).toEqual([
    { to: "c3", message: relayed },
  ]);
  expect(respond(room, cam, '{"type":"send","data":0,"to":"zz"}')[0]?.message.type).toBe("error");
  expect(respond(room, cam, "{}")[0]).toEqual({
    to: "a1",
    message: { type: "error", reason: "Not a message this room knows" },
  });
});

test("rooms: World messages go to the room's World, not to the others", () => {
  expect(parse('{"type":"world","data":{"kind":"world.join"}}')).toEqual({
    type: "world",
    data: { kind: "world.join" },
  });
  expect(parse('{"type":"world"}')).toBeNull();
  expect(respond({ others: [other], now: 1 }, cam, '{"type":"world","data":1}')).toEqual([]);
});
