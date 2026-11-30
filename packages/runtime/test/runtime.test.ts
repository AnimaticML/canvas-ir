import { expect, test } from "bun:test";
import { Execution, sourceTime } from "@canvas-ir/runtime";
import { fallingBox } from "../example/physics";

test("offline stepping is independent of render cadence with the existing Planck provider", () => {
  const slow = fallingBox("slow");
  const fast = fallingBox("fast");
  for (let i = 1; i <= 48; i += 1) {
    slow.execution.advanceTo(i / 24);
  }
  for (let i = 1; i <= 240; i += 1) {
    fast.execution.advanceTo(i / 120);
  }
  expect(slow.stats()).toEqual(fast.stats());
  expect(slow.stats().steps).toBe(120);
  expect(slow.stats().contacts).toBeGreaterThan(0);
  slow.execution.dispose();
  fast.execution.dispose();
});

test("advances steps before tied events, queues same-time callbacks FIFO, and cancels pending work", () => {
  const execution = new Execution("order");
  const order: string[] = [];
  execution.registerSimulation("first-step", { hz: 2, step: () => order.push("step A") });
  execution.registerSimulation("second-step", { hz: 2, step: () => order.push("step B") });
  execution.schedule(0.5, ({ seconds }) => {
    order.push("first");
    execution.schedule(seconds, () => order.push("third"));
  });
  execution.schedule(0.5, () => order.push("second"));
  const cancelled = execution.schedule(0.5, () => order.push("cancelled"));
  if (cancelled.status !== "scheduled") {
    throw new Error("Expected scheduled event");
  }
  expect(cancelled.cancel()).toBe(true);
  execution.advanceTo(0.5);
  expect(order).toEqual(["step A", "step B", "first", "second", "third"]);
  expect(execution.schedule(0, () => {})).toEqual({ status: "late", now: execution.readClock() });
  const pending = execution.schedule(1, () => order.push("disposed"));
  execution.dispose();
  expect(pending.status === "scheduled" && pending.cancel()).toBe(false);
  expect(() => {
    execution.advanceTo(1);
  }).toThrow("disposed");
});

test("sampling a repeated range leaves events untouched and each child clock can pause and seek", () => {
  const execution = new Execution("stage");
  const other = new Execution("stage-copy");
  execution.addClock("film", { rate: 2, seconds: 1 });
  execution.addClock("fast-child", { parent: "film", rate: 24 });
  let eventCount = 0;
  let ready = false;
  const sample = execution.registerSampler("film-provider", "film", {
    readiness: () => (ready ? { status: "ready" } : { status: "pending", reason: "loading" }),
    sample: ({ seconds }) => Math.round(seconds * 24),
  });
  execution.schedule(0.25, () => {
    eventCount += 1;
  });

  expect(sample()).toMatchObject({ status: "pending" });
  ready = true;
  execution.advanceTo(0.5);
  execution.setPaused("film", true);
  execution.advanceTo(1);
  expect(execution.readClock("film").seconds).toBe(2);
  expect(execution.readClock("fast-child").seconds).toBe(24);
  execution.seekClock("film", 3);
  execution.advanceTo(2);
  expect(sample()).toMatchObject({ clock: { clockId: "film", seconds: 3 }, value: 72 });
  expect(other.readClock()).toEqual({ instanceId: "stage-copy", clockId: "world", seconds: 0 });

  const first = sourceTime({ parentStart: 1, sourceStart: 2, duration: 3 }, 2);
  const repeated = sourceTime({ parentStart: 5, sourceStart: 2, duration: 3 }, 6);
  expect(first).toBe(3);
  expect(sample(first)).toEqual(sample(repeated));
  expect(sourceTime({ parentStart: 5, sourceStart: 2, duration: 3 }, 8)).toBeUndefined();
  expect(eventCount).toBe(1);
  expect(execution.readClock().seconds).toBe(2);
  expect(() => {
    execution.advanceTo(1);
  }).toThrow("rewind");
  execution.setPaused("film", false);
  expect(execution.advanceRealtime(0.5, 0.25)).toBe(0.25);
  expect(execution.readClock("film").seconds).toBe(3.5);
});
