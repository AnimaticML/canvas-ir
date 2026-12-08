import { expect, test } from "bun:test";
import { openWorldSource, worldSchema, worldToSource } from "@canvas-ir/world-document";
import { captureBootstrap, joinClient, SequenceAllocator } from "ml-collab-codec";
import type { CheckpointBundle, Decision } from "ml-collab-codec";
import { CardTable } from "../src/card-table";
import { worldSchemaRef } from "../src/world-room";

const source = await Bun.file(new URL("../fixtures/card-table.world", import.meta.url)).text();

const viewers = ["alice", "bob", "observer"] as const;

function outcome(decision: Decision) {
  return decision.kind === "decided" ? decision.receipt.outcome : decision.kind;
}

function play(room: CardTable, move: { player: string; card: string; seq?: number }) {
  const { player, seq = 1 } = move;
  const envelope = room.play(move, { replica: `${player}-1`, seq });
  return { envelope, ...room.submit(envelope, player) };
}

/** A participant joining from a bootstrap of its own projection. */
function rejoin(room: CardTable, principal: string) {
  const bootstrap = captureBootstrap(room.authority, worldSchemaRef, {
    principal,
    table: room.view(principal),
  });
  expect(bootstrap.scope).toEqual({ kind: "restricted", principal });
  return joinClient({
    bootstrap,
    schema: worldSchema,
    allocator: SequenceAllocator.ephemeral(`${principal}-rejoin`),
    actor: principal,
  });
}

function cardsOf(client: ReturnType<typeof rejoin>) {
  return [...client.getSnapshot().table.values()]
    .filter((row) => row.props.kind === "card")
    .map((row) => row.id)
    .sort();
}

test("two players and an observer each see only what their grant allows", () => {
  const room = CardTable.open("cards", source);
  expect(room.visibleCards("observer")).toEqual([]);
  expect(room.visibleCards("alice")).toEqual(["queen-of-spades", "two-of-clubs"]);
  expect(room.visibleCards("bob")).toEqual(["seven-of-hearts"]);
});

test("a card becomes public only when its owner plays it", () => {
  const room = CardTable.open("cards", source);
  const denied = play(room, { player: "bob", card: "queen-of-spades" });
  expect(outcome(denied.decision)).toBe("rejected");
  expect(JSON.stringify(denied.seenBy("bob"))).not.toContain("spades");
  // A forged envelope with Alice's move, submitted as Bob, is refused too.
  const forged = room.play(
    { player: "alice", card: "queen-of-spades" },
    { replica: "bob-1", seq: 2 },
  );
  expect(outcome(room.submit(forged, "bob").decision)).toBe("rejected");
  expect(room.authority.getRevision()).toBe(0);

  const played = play(room, { player: "alice", card: "queen-of-spades" });
  expect(outcome(played.decision)).toBe("applied");
  for (const viewer of ["observer", "bob"]) {
    const seen = JSON.stringify(played.seenBy(viewer));
    expect(seen).toContain("spades");
    expect(seen).not.toContain("clubs");
    expect(seen).not.toContain("hearts");
  }
  expect(room.visibleCards("observer")).toEqual(["queen-of-spades"]);
  expect(room.visibleCards("bob")).toEqual(["queen-of-spades", "seven-of-hearts"]);

  const retry = room.submit(played.envelope, "alice");
  expect(retry.decision).toMatchObject({ kind: "decided", duplicate: true });
  expect(room.authority.getRevision()).toBe(1);
});

test("a player who reconnects gets the current projection, not the missed private events", () => {
  const room = CardTable.open("cards", source);
  play(room, { player: "alice", card: "queen-of-spades" });
  play(room, { player: "alice", card: "two-of-clubs", seq: 2 });
  const bob = rejoin(room, "bob");
  expect(cardsOf(bob)).toEqual(["queen-of-spades", "seven-of-hearts", "two-of-clubs"]);
  expect(bob.getStatus().confirmedRevision).toBe(2);
});

test("the room resumes from its checkpoint: same views, retry is a duplicate, play continues", () => {
  const room = CardTable.open("cards", source);
  const first = play(room, { player: "alice", card: "queen-of-spades" });
  const before = viewers.map((viewer) => cardsOf(rejoin(room, viewer)));
  const saved = JSON.parse(JSON.stringify(room.checkpoint())) as CheckpointBundle;

  const restored = CardTable.restore(saved);
  expect(viewers.map((viewer) => cardsOf(rejoin(restored, viewer)))).toEqual(before);
  const replay = restored.submit(first.envelope, "alice");
  expect(replay.decision).toMatchObject({ kind: "decided", duplicate: true });
  expect(replay.decision.kind === "decided" && replay.decision.receipt).toEqual(
    first.decision.kind === "decided" && first.decision.receipt,
  );
  expect(() => restored.submit(first.envelope, "bob")).toThrow();
  expect(
    outcome(play(restored, { player: "alice", card: "seven-of-hearts", seq: 2 }).decision),
  ).toBe("rejected");
  expect(outcome(play(restored, { player: "bob", card: "seven-of-hearts" }).decision)).toBe(
    "applied",
  );
  expect(restored.authority.getRevision()).toBe(2);
  expect(restored.visibleCards("observer")).toEqual(["queen-of-spades", "seven-of-hearts"]);
  expect(restored.visibleCards("alice")).toContain("two-of-clubs");
});

test("the public export is a portable World; hands stay in the room's checkpoint", () => {
  const room = CardTable.open("cards", source);
  play(room, { player: "alice", card: "queen-of-spades" });
  const portable = worldToSource(room.view("observer"));
  expect(openWorldSource(portable).ok).toBe(true);
  expect(portable).toContain("queen-of-spades");
  expect(portable).not.toContain("hand-alice");
  expect(portable).not.toContain("seven-of-hearts");
  const checkpoint = JSON.stringify(room.checkpoint());
  expect(checkpoint).toContain("seven-of-hearts");
  expect(checkpoint).toContain("two-of-clubs");
});
