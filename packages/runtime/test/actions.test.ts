import { expect, test } from "bun:test";
import { ActionSession } from "../src/actions";

const backend = { read: () => null, step() {}, dispose() {} };

test("tick commands and outcomes retain independent copies of action data", () => {
  const intent = { target: { id: "goal" } };
  const decision = { status: "rejected" as const, reason: "blocked" };
  const seen: string[] = [];
  const session = new ActionSession({
    id: "session",
    hz: 60,
    backend,
    apply: (command: typeof intent) => {
      seen.push(command.target.id);
      command.target.id = "rule-mutated";
      return decision;
    },
  });
  session.submit({ tick: 1, intent });
  intent.target.id = "barrier";
  session.advanceToTick(1);
  decision.reason = "changed-by-rule";
  const [record] = session.outcomes();
  if (!record || record.decision.status !== "rejected") {
    throw new Error("Expected a rejected action");
  }
  record.command.intent.target.id = "changed-by-reader";
  Object.assign(record.decision, { reason: "changed-by-reader" });
  expect(seen).toEqual(["goal"]);
  expect(session.outcomes()).toEqual([
    {
      command: { tick: 1, intent: { target: { id: "goal" } } },
      decision: {
        status: "rejected",
        reason: "blocked",
      },
    },
  ]);
});

test("caller options cannot change the rate of a running session", () => {
  const options = {
    id: "session",
    hz: 60,
    backend,
    apply: () => ({ status: "accepted" as const }),
  };
  const session = new ActionSession<string, null, never>(options);
  session.submit({ tick: 60, intent: "goal" });
  options.hz = 120;
  session.advanceToTick(60);
  expect(session.read()).toMatchObject({ tick: 60, clock: { seconds: 1 } });
  expect(session.outcomes()).toHaveLength(1);
});

test("unsupported data is rejected without adding a command", () => {
  const session = new ActionSession<unknown, null, never>({
    id: "session",
    hz: 60,
    backend,
    apply: () => ({ status: "accepted" }),
  });
  expect(session.submit({ tick: 1, intent: { bytes: new SharedArrayBuffer(8) } })).toEqual({
    status: "rejected",
    reason: "invalid-intent",
  });
  session.advanceToTick(1);
  expect(session.outcomes()).toHaveLength(0);
});

test("arrays must have every index and no extra JSON-omitted properties", () => {
  const session = new ActionSession<unknown, null, never>({
    id: "session",
    hz: 60,
    backend,
    apply: () => ({ status: "accepted" }),
  });
  const sparse = Array<null>(2);
  sparse[1] = null;
  const decorated = Object.assign([null], { extra: true });
  const mixed = Object.assign(Array<null>(1), { extra: true });
  for (const slots of [sparse, decorated, mixed]) {
    expect(session.submit({ tick: 1, intent: { slots } })).toEqual({
      status: "rejected",
      reason: "invalid-intent",
    });
  }
  session.advanceToTick(1);
  expect(session.outcomes()).toHaveLength(0);
});

interface ReplayIntent {
  slots: { value: number }[];
}

function runReplay(intent: ReplayIntent) {
  const session = new ActionSession<ReplayIntent, null, "unexpected">({
    id: "session",
    hz: 60,
    backend,
    apply: ({ slots: [first, second] }) =>
      first && second && first !== second && Object.is(first.value, 0)
        ? { status: "accepted" }
        : { status: "rejected", reason: "unexpected" },
  });
  expect(session.submit({ tick: 1, intent })).toEqual({ status: "queued", tick: 1 });
  session.advanceToTick(1);
  return session.outcomes();
}

test("accepted actions have identical rule results after a JSON round trip", () => {
  const value = { value: -0 };
  const intent = { slots: [value, value] };
  const captured = runReplay(intent);
  const restored = JSON.parse(JSON.stringify(captured[0]?.command.intent)) as ReplayIntent;
  expect(captured[0]?.decision).toEqual({ status: "accepted" });
  expect(runReplay(restored)).toEqual(captured);
});

test("disposal inside an action finishes its outcome and stops the tick", () => {
  const calls: string[] = [];
  const session = new ActionSession<string, null, never>({
    id: "session",
    hz: 60,
    backend: {
      ...backend,
      step() {
        calls.push("step");
      },
      dispose() {
        calls.push("dispose");
      },
    },
    apply(intent) {
      calls.push(intent);
      if (intent === "finish") {
        session.dispose();
      }
      return { status: "accepted" };
    },
  });
  session.submit({ tick: 1, intent: "finish" });
  session.submit({ tick: 1, intent: "later" });
  session.submit({ tick: 2, intent: "next tick" });
  session.advanceToTick(2);
  session.dispose();
  expect(calls).toEqual(["finish", "dispose"]);
  expect(session.outcomes()).toEqual([
    { command: { tick: 1, intent: "finish" }, decision: { status: "accepted" } },
  ]);
});
