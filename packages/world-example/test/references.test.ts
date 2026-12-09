import { expect, test } from "bun:test";
import {
  moveEntity,
  openWorldJson,
  openWorldSource,
  projectWorld,
  ResourceLoader,
  resolveDocument,
  worldToJson,
} from "@canvas-ir/world-document";
import type { DocumentReadiness, ResourceFetch, WorldSnapshot } from "@canvas-ir/world-document";
import type { Table } from "ml-collab-codec";
import { WorldLibrary } from "../src/world-library";
import { WorldRoom } from "../src/world-room";

const fixture = (name: string) => new URL(`../fixtures/${name}`, import.meta.url);

const [tabletSource, boardSource, badge] = await Promise.all([
  Bun.file(fixture("tablet.world")).text(),
  Bun.file(fixture("board.world")).text(),
  Bun.file(fixture("badge.svg")).bytes(),
]);

function world(table: Table): WorldSnapshot {
  const projected = projectWorld(table);
  if (!projected.ok) {
    throw new Error("World does not project");
  }
  return projected.value;
}

function tablet(): WorldSnapshot {
  const opened = openWorldSource(tabletSource);
  if (!opened.ok) {
    throw new Error("Tablet does not open");
  }
  return world(opened.value);
}

// World versions only add to the ones before, so this reader opens versions 1 to 3.
const readsWorld = (format: string, version: string) =>
  format === "canvas-ir.world" && Number(version) <= 3;

/** A board room at revision 2: the note moved once, then once more. */
function library() {
  const room = WorldRoom.open("board", boardSource);
  for (const x of [80, 120]) {
    const client = room.join({ actor: "author", replica: `author-${String(x)}`, lastSeq: 0 });
    client.transact((builder) => {
      moveEntity(builder, "note", { x, y: 40 });
    });
    const request = client.nextRequest();
    if (request) {
      room.submit(request, "author");
    }
  }
  const shelf = new WorldLibrary();
  shelf.add(room, ["alice"]);
  return { room, shelf };
}

function notePosition(readiness: DocumentReadiness) {
  if (readiness.state !== "ready") {
    throw new Error(readiness.reason);
  }
  const opened = openWorldJson(readiness.document.content);
  if (!opened.ok) {
    throw new Error("Referenced board does not open");
  }
  return world(opened.value).entities.get("note")?.position;
}

test("a World references other documents by format, ID and optional revision", () => {
  const room = tablet();
  expect(room.documents.get("sketch-board")).toEqual({
    id: "sketch-board",
    format: "canvas-ir.world",
    formatVersion: "2",
    target: "board",
    revision: 1,
  });
  expect(room.documents.get("live-board")?.revision).toBeUndefined();
  expect(room.entities.get("tablet")?.documentId).toBe("sketch-board");
  const json: unknown = JSON.parse(JSON.stringify(worldToJson(openWorldSourceOrThrow())));
  const reopened = openWorldJson(json);
  expect(reopened.ok && world(reopened.value).documents).toEqual(room.documents);
  expect(
    openWorldSource(tabletSource.replace('document="live-board"', 'document="nowhere"')).ok,
  ).toBe(false);
});

function openWorldSourceOrThrow(): Table {
  const opened = openWorldSource(tabletSource);
  if (!opened.ok) {
    throw new Error("Tablet does not open");
  }
  return opened.value;
}

test("a pinned reference opens that revision; an unpinned one follows the latest", () => {
  const { room, shelf } = library();
  const refs = tablet().documents;
  const source = shelf.sourceFor("alice");
  const pinned = refs.get("sketch-board");
  const live = refs.get("live-board");
  if (!pinned || !live) {
    throw new Error("Missing references");
  }
  expect(room.revision).toBe(2);
  expect(notePosition(resolveDocument(pinned, source, readsWorld))).toEqual({ x: 80, y: 40 });
  expect(notePosition(resolveDocument(live, source, readsWorld))).toEqual({ x: 120, y: 40 });

  expect(resolveDocument(pinned, shelf.sourceFor("bob"), readsWorld)).toMatchObject({
    state: "forbidden",
  });
  expect(resolveDocument({ ...pinned, target: "atlas" }, source, readsWorld)).toMatchObject({
    state: "missing",
  });
  expect(resolveDocument({ ...pinned, revision: 9 }, source, readsWorld)).toMatchObject({
    state: "unavailable",
    reason: "board at revision 9 is unavailable",
  });
  expect(resolveDocument({ ...pinned, format: "ml.avml" }, source, readsWorld)).toMatchObject({
    state: "unsupported",
    reason: "board is canvas-ir.world, not ml.avml",
  });
  expect(resolveDocument(pinned, source, () => false)).toMatchObject({ state: "unsupported" });
});

test("a resource loads only when its content matches its digest", async () => {
  const poster = tablet().resourceEntries.get("badge");
  if (!poster) {
    throw new Error("Missing resource");
  }
  expect(poster).toMatchObject({ type: "image/svg+xml", uri: "samples/badge.svg" });
  const serve =
    (status: number, bytes?: Uint8Array): ResourceFetch =>
    () =>
      Promise.resolve({ status, ...(bytes ? { bytes } : {}) });
  const loader = new ResourceLoader(serve(200, badge));
  const loading = loader.load(poster);
  expect(loader.status("badge")).toEqual({ state: "loading" });
  expect(await loading).toEqual({ state: "ready", bytes: badge });

  const tampered = badge.map((byte, index) => (index === 10 ? byte ^ 1 : byte));
  expect(await new ResourceLoader(serve(200, tampered)).load(poster)).toMatchObject({
    state: "mismatch",
    expected: poster.digest,
  });
  expect(await new ResourceLoader(serve(404)).load(poster)).toMatchObject({ state: "missing" });
  expect(await new ResourceLoader(serve(403)).load(poster)).toMatchObject({ state: "forbidden" });
});
