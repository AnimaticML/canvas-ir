import { expect, test } from "bun:test";
import { openWorldSource, worldSchema, worldToSource } from "@canvas-ir/world-document";
import { captureBootstrap, exportCheckpoint, joinClient, SequenceAllocator } from "ml-collab-codec";
import { openCardTable, visibleCards } from "../src/card-table";
import { worldSchemaRef } from "../src/world-room";

const source = await Bun.file(new URL("../fixtures/card-table.world", import.meta.url)).text();

const play = (player: string, card: string, seq: number) => ({
  principal: player,
  card,
  request: { replica: `${player}-1`, seq },
});

function submit(room: ReturnType<typeof openCardTable>, move: ReturnType<typeof play>) {
  return room.submitAction(move.principal, "playCard", { card: move.card }, move.request);
}

test("two players and an observer each see only what their grant allows", () => {
  const room = openCardTable("cards", source);
  expect(visibleCards(room, "observer")).toEqual([]);
  expect(visibleCards(room, "alice")).toEqual(["queen-of-spades", "two-of-clubs"]);
  expect(visibleCards(room, "bob")).toEqual(["seven-of-hearts"]);
});

test("a card becomes public only when its owner plays it", () => {
  const room = openCardTable("cards", source);
  const denied = submit(room, play("bob", "queen-of-spades", 1));
  expect(denied.decision).toMatchObject({ receipt: { outcome: "rejected" } });
  expect(JSON.stringify(denied.eventsFor("bob"))).not.toContain("spades");
  expect(room.authority.getRevision()).toBe(0);

  const played = submit(room, play("alice", "queen-of-spades", 1));
  expect(played.decision).toMatchObject({ receipt: { outcome: "applied" } });
  for (const viewer of ["observer", "bob"]) {
    const events = JSON.stringify(played.eventsFor(viewer));
    expect(events).toContain("spades");
    expect(events).not.toContain("clubs");
    expect(events).not.toContain("hearts");
    expect(events).not.toContain("receipt");
  }
  expect(visibleCards(room, "observer")).toEqual(["queen-of-spades"]);
  expect(visibleCards(room, "bob")).toEqual(["queen-of-spades", "seven-of-hearts"]);

  const retry = submit(room, play("alice", "queen-of-spades", 1));
  expect(retry).toBe(played);
  expect(room.authority.getRevision()).toBe(1);
});

test("a player who reconnects gets the current projection, not the missed private events", () => {
  const room = openCardTable("cards", source);
  submit(room, play("alice", "queen-of-spades", 1));
  submit(room, play("alice", "two-of-clubs", 2));
  const bootstrap = captureBootstrap(room.authority, worldSchemaRef, {
    principal: "bob",
    table: room.view("bob"),
  });
  expect(bootstrap.scope).toEqual({ kind: "restricted", principal: "bob" });
  const bob = joinClient({
    bootstrap,
    schema: worldSchema,
    allocator: SequenceAllocator.ephemeral("bob-2"),
    actor: "bob",
  });
  const cards = [...bob.getSnapshot().table.values()]
    .filter((row) => row.props.kind === "card")
    .map((row) => row.id)
    .sort();
  expect(cards).toEqual(["queen-of-spades", "seven-of-hearts", "two-of-clubs"]);
  expect(bob.getStatus().confirmedRevision).toBe(2);
});

test("the public export is a portable World; hands stay in the room's checkpoint", () => {
  const room = openCardTable("cards", source);
  submit(room, play("alice", "queen-of-spades", 1));
  const exported = room.exportFor("observer");
  const portable = worldToSource(new Map(exported.rows.map((row) => [row.id, row])));
  expect(openWorldSource(portable).ok).toBe(true);
  expect(portable).toContain("queen-of-spades");
  expect(portable).not.toContain("hand-alice");
  expect(portable).not.toContain("seven-of-hearts");
  const checkpoint = JSON.stringify(exportCheckpoint(room.authority, worldSchemaRef));
  expect(checkpoint).toContain("seven-of-hearts");
  expect(checkpoint).toContain("two-of-clubs");
});
