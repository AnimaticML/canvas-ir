import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { createPlay } from "../src/play";
import type { MoveTo } from "../src/play";

const source = await Bun.file(new URL("../fixtures/play.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

const command = (destinationId: string, actionId = "move-1"): MoveTo => ({
  actionId,
  kind: "move-to",
  objectId: "token",
  destinationId,
});

const trace = [
  { tick: 1, intent: command("barrier") },
  { tick: 1, intent: command("goal", "move-2") },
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

async function identified(play: ReturnType<typeof createPlay>) {
  const result = await play.capture("overview", "token");
  if (result.status !== "ready") {
    throw new Error("Expected a ready observation");
  }
  const [clock] = result.state.clocks;
  const [answer] = result.answers;
  if (!clock || !answer?.object) {
    throw new Error("Expected a clock and observed object");
  }
  return { state: result.state, clock, source: answer.object.source, answer };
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
    const left = stepwise.session.read();
    const right = continuous.session.read();
    expect(left.state).toEqual(right.state);
    expect(left.tick).toBe(right.tick);
    expect(left.clock.seconds).toBe(right.clock.seconds);
    expect(stepwise.session.outcomes()).toEqual(continuous.session.outcomes());
    expect(stepwise.terminalEvents()).toEqual(continuous.terminalEvents());
    expect(continuous.terminalEvents()).toEqual([
      { ...command("goal", "move-2"), tick: 80, status: "completed" },
    ]);
    expect(continuous.session.outcomes().map(({ decision }) => decision)).toEqual([
      { status: "rejected", reason: "not-a-destination" },
      { status: "accepted" },
    ]);
    expect(
      continuous.session.read().state.find(({ id }) => id === "token")?.position.x,
    ).toBeCloseTo(2, 4);
  } finally {
    stepwise.session.dispose();
    continuous.session.dispose();
  }
});

test("parallel sessions share authored source IDs but have independent identities and state", async () => {
  const first = createPlay(source, wasm);
  const second = createPlay(source, wasm);
  try {
    first.session.submit({ tick: 1, intent: command("goal") });
    first.session.advanceToTick(120);
    second.session.advanceToTick(120);
    const left = await identified(first);
    const right = await identified(second);
    expect(left.state.instanceId).not.toBe(right.state.instanceId);
    expect(left.clock.instanceId).toBe(left.state.instanceId);
    expect(right.clock.instanceId).toBe(right.state.instanceId);
    expect(left.clock.seconds).toBe(right.clock.seconds);
    expect(left.source).toEqual(right.source);
    expect(left.answer).not.toEqual(right.answer);
  } finally {
    first.session.dispose();
    second.session.dispose();
  }
});

test("an accepted target does not move a body through a static obstacle", () => {
  const custom = source
    .replace('position.z="0.95"', 'position.z="0"')
    .replace('id="token"', 'id="sled"')
    .replace('id="goal"', 'id="dock"')
    .replace('id="barrier"', 'id="wall"');
  const { session, terminalEvents } = createPlay(custom, wasm);
  const intent = { ...command("dock"), objectId: "sled" };
  try {
    session.submit({ tick: 1, intent });
    session.advanceToTick(120);
    expect(session.outcomes()[0]?.decision).toEqual({ status: "accepted" });
    const token = session.read().state.find(({ id }) => id === "sled");
    expect(token?.position.x).toBeCloseTo(-0.7, 1);
    expect(terminalEvents()).toEqual([
      { ...intent, tick: 56, status: "stopped", reason: "no-progress" },
    ]);
  } finally {
    session.dispose();
  }
});
