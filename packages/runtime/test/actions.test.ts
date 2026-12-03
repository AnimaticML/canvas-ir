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
