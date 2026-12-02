import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { createPlay } from "../src/play";
import type { MoveTo } from "../src/play";

const source = await Bun.file(new URL("../fixtures/play.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

const command = (destinationId: string): MoveTo => ({
  kind: "move-to",
  objectId: "token",
  destinationId,
});

const trace = [
  { tick: 1, intent: command("barrier") },
  { tick: 1, intent: command("goal") },
  { tick: 35, intent: { ...command("goal"), objectId: "barrier" } },
];

async function verifyViews(play: ReturnType<typeof createPlay>): Promise<void> {
  const before = play.session.read();
  const overview = await play.capture("overview", "token");
  const close = await play.capture("close", "token");
  expect(overview).toMatchObject({
    status: "ready",
    answers: [{ object: { source: { documentId: "delivery-board", objectId: "token" } } }],
  });
  expect(close).toMatchObject({ status: "ready", state: { occurrenceId: "close", revision: 25 } });
  expect(play.session.read()).toEqual(before);
}

test("one action trace gives the same stepwise and continuous results with Havok", async () => {
  const stepwise = createPlay(source, wasm);
  const continuous = createPlay(source, wasm);
  try {
    for (const entry of trace) {
      expect(stepwise.session.submit(entry)).toEqual(continuous.session.submit(entry));
    }
    for (let tick = 1; tick <= 25; tick += 1) {
      stepwise.session.advanceToTick(tick);
    }
    await verifyViews(stepwise);
    for (let tick = 26; tick <= 120; tick += 1) {
      stepwise.session.advanceToTick(tick);
    }
    continuous.session.advanceToTick(120);
    expect(stepwise.session.read()).toEqual(continuous.session.read());
    expect(stepwise.session.outcomes()).toEqual(continuous.session.outcomes());
    expect(continuous.session.outcomes().map(({ decision }) => decision)).toEqual([
      { status: "rejected", reason: "not-a-destination" },
      { status: "accepted" },
      { status: "rejected", reason: "not-movable" },
    ]);
    expect(
      continuous.session.read().state.find(({ id }) => id === "token")?.position.x,
    ).toBeCloseTo(2, 4);
  } finally {
    stepwise.session.dispose();
    continuous.session.dispose();
  }
});

test("an accepted target does not move a body through a static obstacle", () => {
  const { session } = createPlay(source.replace('position.z="0.95"', 'position.z="0"'), wasm);
  try {
    session.submit({ tick: 1, intent: command("goal") });
    session.advanceToTick(120);
    expect(session.outcomes()[0]?.decision).toEqual({ status: "accepted" });
    const token = session.read().state.find(({ id }) => id === "token");
    expect(token?.position.x).toBeCloseTo(-0.7, 1);
  } finally {
    session.dispose();
  }
});
