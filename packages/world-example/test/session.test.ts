import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { moveEntity, projectWorld } from "@canvas-ir/world-document";
import type { Decision, Table } from "ml-collab-codec";
import { breakableCatalog } from "../src/breakable-component";
import { PlaySession } from "../src/play-session";
import type { RunCheckpoint } from "../src/play-session";
import { WorldRoom } from "../src/world-room";
import type { RoomCheckpoint } from "../src/world-room";

const source = await Bun.file(
  new URL("../fixtures/breakable-pinned.world", import.meta.url),
).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

const wall = "clay-screen";

function world(table: Table) {
  const projected = projectWorld(table);
  if (!projected.ok) {
    throw new Error("World does not project");
  }
  return projected.value;
}

function outcome(decision: Decision | undefined) {
  return decision?.kind === "decided" ? decision.receipt.outcome : decision?.kind;
}

/** Another participant moves the sled's start: an edit unrelated to the wall. */
function editSled(room: WorldRoom, z: number): void {
  const editor = room.join({
    actor: "editor",
    replica: `editor-${String(z).replace(/\W/g, "")}`,
    lastSeq: 0,
  });
  editor.transact((builder) => {
    moveEntity(builder, "sled", { x: 0, y: 0, z });
  });
  const request = editor.nextRequest();
  if (!request) {
    throw new Error("No edit");
  }
  expect(outcome(room.submit(request, "editor"))).toBe("applied");
}

/** The room's checkpoint as a store would return it. */
function stored(room: WorldRoom, session: PlaySession): RoomCheckpoint<RunCheckpoint> {
  return JSON.parse(
    JSON.stringify(room.checkpoint([session.checkpoint()], 16)),
  ) as RoomCheckpoint<RunCheckpoint>;
}

function firstRun(saved: RoomCheckpoint<RunCheckpoint>): RunCheckpoint {
  const [run] = saved.runs;
  if (!run) {
    throw new Error("No run saved");
  }
  return run;
}

function winningRun(room: WorldRoom) {
  const session = PlaySession.begin({ room, actor: "player", replica: "player-1", wasm });
  session.play("approach");
  session.play("cross");
  expect(session.game.read().result).toBe("won");
  return session;
}

test("a run commits its break once, with provenance, over an unrelated concurrent edit", () => {
  const room = WorldRoom.open("corridor", source, breakableCatalog);
  const session = winningRun(room);
  editSled(room, -2.6);
  const commit = session.commit(wall);
  if (commit.status !== "ready") {
    throw new Error(commit.status);
  }
  expect(commit.request.baseRevision).toBe(0);
  const decision = session.send(commit.request);
  expect(outcome(decision)).toBe("applied");
  expect(room.provenanceOf(commit.request)).toEqual({
    request: { replica: "player-1", seq: commit.request.seq },
    actor: "player",
    baseRevision: 0,
    tick: 300,
    committedRevision: 2,
  });
  const after = world(room.table);
  expect(after.entities.get(wall)?.parameters?.broken).toBe(true);
  expect(after.components.get("breakable")?.declaration).toBe("1.1.0");
  expect(after.entities.get("sled")?.position.z).toBe(-2.6);
  expect(world(session.world).entities.get("sled")?.position.z).toBe(-2.6);

  const retry = session.resend();
  expect(retry).toBeUndefined();
  const duplicate = room.submit(commit.request, "player", 300);
  expect(duplicate).toMatchObject({ kind: "decided", duplicate: true });
  expect(outcome(duplicate)).toBe("applied");
  expect(room.revision).toBe(2);
  session.dispose();
});

test("a retry after a lost receipt carries the same identity and applies once", () => {
  const room = WorldRoom.open("corridor", source, breakableCatalog);
  const session = winningRun(room);
  const commit = session.commit(wall);
  if (commit.status !== "ready") {
    throw new Error(commit.status);
  }
  room.submit(commit.request, "player", 300);
  editSled(room, -2.6);
  const retry = session.resend();
  expect(retry).toEqual(commit.request);
  const decision = session.send(commit.request);
  expect(decision).toMatchObject({ kind: "decided", duplicate: true });
  expect(room.revision).toBe(2);
  expect(world(session.world).entities.get(wall)?.parameters?.broken).toBe(true);
  expect(world(session.world).entities.get("sled")?.position.z).toBe(-2.6);
  session.dispose();
});

test("an editor changing the wall during the run makes the commit stale", () => {
  const room = WorldRoom.open("corridor", source, breakableCatalog);
  const session = winningRun(room);
  const editor = room.join({ actor: "editor", replica: "editor-1", lastSeq: 0 });
  editor.transact((builder) => builder.set(wall, ["parameters", "threshold"], 9));
  const edit = editor.nextRequest();
  if (!edit) {
    throw new Error("No edit");
  }
  expect(outcome(room.submit(edit, "editor"))).toBe("applied");

  // Sent before the run heard of the edit: the room rejects it.
  const commit = session.commit(wall);
  if (commit.status !== "ready") {
    throw new Error(commit.status);
  }
  const decision = session.send(commit.request);
  expect(decision).toMatchObject({
    kind: "decided",
    receipt: { outcome: "rejected", reason: "conflict: stale action reads" },
  });
  expect(room.provenanceOf(commit.request)).toBeUndefined();
  expect(world(room.table).entities.get(wall)?.parameters).toMatchObject({ threshold: 9 });
  expect(world(room.table).entities.get(wall)?.parameters?.broken).toBeUndefined();

  // Once the run has the edit, it refuses to author the commit at all.
  expect(session.commit(wall).status).toBe("stale");
  session.dispose();
});

test("a restart resumes the run from the room's checkpoint and a retry applies once", () => {
  const room = WorldRoom.open("corridor", source, breakableCatalog);
  const session = winningRun(room);
  const before = session.board.read();
  const commit = session.commit(wall);
  if (commit.status !== "ready") {
    throw new Error(commit.status);
  }
  editSled(room, -2.6);
  // The commit reached the room, then the room went down before replying.
  room.submit(commit.request, "player", 300);
  const saved = stored(room, session);
  session.dispose();

  const restored = WorldRoom.restore(saved, breakableCatalog);
  const resumed = PlaySession.resume({ room: restored, wasm }, firstRun(saved));
  expect(resumed.board.read()).toEqual(before);
  expect(resumed.game.read().result).toBe("won");
  // Rejoining replays the room's history, which already holds the commit.
  expect(resumed.resend()).toBeUndefined();
  expect(world(resumed.world).entities.get(wall)?.parameters?.broken).toBe(true);
  // A copy of the request still buffered on the way gets the stored receipt.
  const retry = commit.request;
  expect(resumed.send(retry)).toMatchObject({ kind: "decided", duplicate: true });
  expect(restored.revision).toBe(2);
  expect(restored.provenanceOf(retry)).toMatchObject({ tick: 300, baseRevision: 0 });
  const after = world(restored.table);
  expect(after.entities.get(wall)?.parameters?.broken).toBe(true);
  expect(after.entities.get("sled")?.position.z).toBe(-2.6);
  resumed.dispose();
});

test("a restart before the commit arrived delivers it once from the saved session", () => {
  const room = WorldRoom.open("corridor", source, breakableCatalog);
  const session = winningRun(room);
  const commit = session.commit(wall);
  if (commit.status !== "ready") {
    throw new Error(commit.status);
  }
  const saved = stored(room, session);
  session.dispose();
  const restored = WorldRoom.restore(saved, breakableCatalog);
  editSled(restored, -2.6);
  const resumed = PlaySession.resume({ room: restored, wasm }, firstRun(saved));
  const retry = resumed.resend();
  expect(retry).toEqual(commit.request);
  if (!retry) {
    throw new Error("Nothing in flight");
  }
  expect(outcome(resumed.send(retry))).toBe("applied");
  expect(outcome(resumed.send(retry))).toBe("applied");
  expect(restored.revision).toBe(2);
  expect(world(restored.table).entities.get("sled")?.position.z).toBe(-2.6);
  resumed.dispose();
});

test("undo removes the committed break but not the run's elapsed play or other edits", () => {
  const room = WorldRoom.open("corridor", source, breakableCatalog);
  const session = winningRun(room);
  const commit = session.commit(wall);
  if (commit.status !== "ready") {
    throw new Error(commit.status);
  }
  session.send(commit.request);
  editSled(room, -2.6);
  session.sync();
  expect(outcome(session.undo())).toBe("applied");
  const after = world(room.table);
  expect(after.entities.get(wall)?.parameters?.broken).toBeUndefined();
  expect(after.components.get("breakable")?.declaration).toBe("1.0.0");
  expect(after.entities.get("sled")?.position.z).toBe(-2.6);
  expect(session.board.read().wall.state).toBe("broken");
  expect(session.game.read().result).toBe("won");
  expect(room.provenanceOf(commit.request)?.committedRevision).toBe(1);
  session.dispose();
});
