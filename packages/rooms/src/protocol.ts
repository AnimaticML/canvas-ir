// What people in a room say to it and what it says back, as pure functions of who is there: the Durable Object
// (worker.ts) only carries the messages. A person joins with a name and a role (a camera, a viewer) in the address,
// pings to learn the server's time, and sends anything else to everyone in the room or to one of them.

export interface Peer {
  readonly id: string;
  readonly name: string;
  readonly role: string;
}

export type ClientMessage =
  | { readonly type: "ping"; readonly sent: number }
  | { readonly type: "send"; readonly data: unknown; readonly to?: string }
  /** For the World the room itself holds (world.ts); the room answers as the peer `ROOM`. */
  | { readonly type: "world"; readonly data: unknown };

/**
 * The room itself, when it speaks for the World it holds. Peer IDs are eight
 * hexadecimal digits, so no one else can be it.
 */
export const ROOM: Peer = { id: "room", name: "Room", role: "room" };

export type ServerMessage =
  | {
      readonly type: "welcome";
      readonly you: Peer;
      readonly peers: readonly Peer[];
      readonly server: number;
    }
  | { readonly type: "joined"; readonly peer: Peer }
  | { readonly type: "left"; readonly id: string }
  | { readonly type: "pong"; readonly sent: number; readonly server: number }
  | {
      readonly type: "message";
      readonly from: string;
      readonly data: unknown;
      readonly server: number;
    }
  | { readonly type: "error"; readonly reason: string };

/** One message for one peer, by id. */
export interface Outgoing {
  readonly to: string;
  readonly message: ServerMessage;
}

/** Room names in the address: letters, digits, `-` and `_`, up to 64. */
export const ROOM_NAME = /^\/rooms\/([\w-]{1,64})$/;

const LABEL = 40;

const label = (value: string | null, fallback: string): string =>
  value?.trim().slice(0, LABEL) || fallback;

/** Who joins, from the address's `name` and `role`. */
export const peerOf = (search: URLSearchParams, id: string): Peer => ({
  id,
  name: label(search.get("name"), id),
  role: label(search.get("role"), "viewer"),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const read = (value: Record<string, unknown>): ClientMessage | null => {
  if (value.type === "ping") {
    return typeof value.sent === "number" ? { type: "ping", sent: value.sent } : null;
  }
  if (!("data" in value)) {
    return null;
  }
  if (value.type === "world") {
    return { type: "world", data: value.data };
  }
  if (value.type !== "send") {
    return null;
  }
  return typeof value.to === "string"
    ? { type: "send", data: value.data, to: value.to }
    : { type: "send", data: value.data };
};

/** A message a person sent, or null when it is not one the room knows. */
export const parse = (text: string): ClientMessage | null => {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isRecord(value) ? read(value) : null;
};

/** A peer arrives: it is welcomed with everyone already there, and they are told. */
export const arrive = (others: readonly Peer[], peer: Peer, now: number): Outgoing[] => [
  { to: peer.id, message: { type: "welcome", you: peer, peers: others, server: now } },
  ...others.map((other) => ({ to: other.id, message: { type: "joined", peer } as const })),
];

/** A peer leaves: the rest are told. */
export const leave = (others: readonly Peer[], id: string): Outgoing[] =>
  others.map((other) => ({ to: other.id, message: { type: "left", id } }));

/** What the room answers to a message from `from`, with `others` in the room and the server's clock at `now`. */
export const respond = (
  room: { readonly others: readonly Peer[]; readonly now: number },
  from: Peer,
  text: string,
): Outgoing[] => {
  const message = parse(text);
  if (!message) {
    return [{ to: from.id, message: { type: "error", reason: "Not a message this room knows" } }];
  }
  if (message.type === "ping") {
    return [{ to: from.id, message: { type: "pong", sent: message.sent, server: room.now } }];
  }
  if (message.type === "world") {
    // The worker answers these from the World it holds.
    return [];
  }
  const relayed = { type: "message", from: from.id, data: message.data, server: room.now } as const;
  const to =
    message.to === undefined ? room.others : room.others.filter((peer) => peer.id === message.to);
  if (to.length === 0 && message.to !== undefined) {
    return [{ to: from.id, message: { type: "error", reason: `No one here is ${message.to}` } }];
  }
  return to.map((peer) => ({ to: peer.id, message: relayed }));
};
