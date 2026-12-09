import { expect, test } from "bun:test";
import {
  ComponentCatalog,
  moveEntity,
  pinComponent,
  projectWorld,
  runAction,
} from "@canvas-ir/world-document";
import type { ActionRequest } from "@canvas-ir/world-document";
import type { Client, Decision, Table } from "ml-collab-codec";
import { breakableCode, breakableV11 } from "../src/breakable-component";
import { chartCode, chartV1 } from "../src/chart-component";
import { WorldRoom } from "../src/world-room";

const source = await Bun.file(
  new URL("../fixtures/breakable-pinned.world", import.meta.url),
).text();

function world(table: Table) {
  const projected = projectWorld(table);
  if (!projected.ok) {
    throw new Error("World does not project");
  }
  return projected.value;
}

function outcome(decision: Decision) {
  return decision.kind === "decided" ? decision.receipt : decision;
}

/** Send a client's next request as `actor` and bring it up to date. */
function send(room: WorldRoom, client: Client, actor: string) {
  const request = client.nextRequest();
  if (!request) {
    throw new Error("Nothing to send");
  }
  const decision = room.submit(request, actor);
  room.deliver(client, decision);
  return outcome(decision);
}

function act(client: Client, catalog: ComponentCatalog, request: ActionRequest) {
  client.transact((builder) => {
    runAction(builder, world(client.getSnapshot().table), { catalog, request });
  });
}

function addChart(client: Client): void {
  client.transact((builder) => {
    pinComponent(builder, "chart", chartV1);
    builder.insertNode("$root", 0, {
      tag: "entity",
      id: "visits",
      props: {
        kind: "chart",
        component: "chart",
        position: { x: 1, y: 0, z: 0 },
        parameters: { kind: "bar", series: [{ label: "Mon", value: 3 }] },
      },
    });
  });
}

test("a component installed while the room runs is admitted from then on, beside other edits", () => {
  const catalog = new ComponentCatalog([breakableV11]);
  const room = WorldRoom.open("corridor", source, catalog);
  const author = room.join({ actor: "author", replica: "author-1", lastSeq: 0 });
  const editor = room.join({ actor: "editor", replica: "editor-1", lastSeq: 0 });

  addChart(author);
  expect(send(room, author, "author")).toMatchObject({
    outcome: "rejected",
    reason: expect.stringContaining("canvas-ir.chart is not installed") as unknown,
  });

  editor.transact((builder) => {
    moveEntity(builder, "sled", { x: 0, y: 0, z: -2.6 });
  });
  catalog.install(chartV1, chartCode);
  addChart(author);
  expect(send(room, author, "author")).toMatchObject({ outcome: "applied" });
  expect(send(room, editor, "editor")).toMatchObject({ outcome: "applied" });

  act(author, catalog, {
    entityId: "visits",
    action: "addPoint",
    role: "author",
    params: { label: "Tue", value: 5 },
  });
  expect(send(room, author, "author")).toMatchObject({ outcome: "applied" });
  const after = world(room.table);
  expect(after.entities.get("visits")?.parameters?.series).toEqual([
    { label: "Mon", value: 3 },
    { label: "Tue", value: 5 },
  ]);
  expect(after.entities.get("sled")?.position.z).toBe(-2.6);
});

test("actions check role and parameters, and the room refuses invalid instance data", () => {
  const catalog = new ComponentCatalog([breakableV11, chartV1]);
  catalog.install(chartV1, chartCode);
  const room = WorldRoom.open("corridor", source, catalog);
  const author = room.join({ actor: "author", replica: "author-1", lastSeq: 0 });
  addChart(author);
  send(room, author, "author");
  const call = { entityId: "visits", action: "addPoint" } as const;
  expect(() => {
    act(author, catalog, { ...call, role: "author", params: { label: "Tue", value: "five" } });
  }).toThrow("expected number");
  expect(() => {
    act(author, catalog, { ...call, role: "player", params: { label: "Tue", value: 5 } });
  }).toThrow("addPoint needs the author role");
  expect(() => {
    act(author, catalog, { entityId: "visits", action: "remove", role: "author" });
  }).toThrow("has no action remove");

  author.transact((builder) => {
    builder.set("visits", ["parameters", "series"], "not a list");
  });
  expect(send(room, author, "author")).toMatchObject({
    outcome: "rejected",
    reason: expect.stringContaining("visits cannot be written: series") as unknown,
  });
});

test("a player may run the actions declared for players and nothing else", () => {
  const catalog = new ComponentCatalog([breakableV11]);
  catalog.install(breakableV11, breakableCode);
  const room = WorldRoom.open("corridor", source, catalog);
  room.grant("visitor", "player");
  const author = room.join({ actor: "author", replica: "author-1", lastSeq: 0 });
  author.transact((builder) => {
    pinComponent(builder, "breakable", breakableV11);
  });
  expect(send(room, author, "author")).toMatchObject({ outcome: "applied" });

  const visitor = room.join({ actor: "visitor", replica: "visitor-1", lastSeq: 0 });
  visitor.transact((builder) => {
    builder.set("clay-screen", ["parameters", "threshold"], 0.1);
  });
  expect(send(room, visitor, "visitor")).toMatchObject({
    outcome: "rejected",
    reason: "not authorized",
  });
  act(visitor, catalog, { entityId: "clay-screen", action: "keepOpen", role: "player" });
  expect(send(room, visitor, "visitor")).toMatchObject({ outcome: "applied" });
  expect(world(room.table).entities.get("clay-screen")?.parameters).toMatchObject({
    broken: true,
    threshold: 2.2,
  });
});

test("an implementation that writes outside its declared scope is refused before sending", () => {
  const catalog = new ComponentCatalog([breakableV11]);
  catalog.install(breakableV11, {
    ...breakableCode,
    actions: {
      keepOpen: (builder, { entity }) => {
        builder.set(entity.id, ["parameters", "threshold"], 0.1);
      },
    },
  });
  const room = WorldRoom.open("corridor", source, catalog);
  const author = room.join({ actor: "author", replica: "author-1", lastSeq: 0 });
  expect(() => {
    act(author, catalog, { entityId: "clay-screen", action: "keepOpen", role: "author" });
  }).toThrow("keepOpen needs the player role");
  expect(() => {
    act(author, catalog, { entityId: "clay-screen", action: "keepOpen", role: "system" });
  }).toThrow("keepOpen wrote outside broken");
  expect(author.nextRequest()).toBeUndefined();
});
