import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import type { Observation } from "@canvas-ir/observation";
import { createCinema, createInterview, openSequenceSource } from "../src";

const [interviewSource, cinemaSource, sequenceSource] = await Promise.all([
  Bun.file(new URL("../../world-document/fixtures/interview.world", import.meta.url)).text(),
  Bun.file(new URL("../fixtures/cinema.world", import.meta.url)).text(),
  Bun.file(new URL("../fixtures/interview.sequence", import.meta.url)).text(),
]);

const sequence = openSequenceSource(sequenceSource);

function captured(result: Observation) {
  if (result.status !== "ready") {
    throw new Error(`Expected capture, got ${result.status}`);
  }
  return result;
}

const shot = { occurrenceId: "shot", parentSeconds: 1, entityId: "guest" };

const reverse = { occurrenceId: "reverse-shot", parentSeconds: 5.5, entityId: "guest" };

async function capturePair(interview: ReturnType<typeof createInterview>, inspect = false) {
  const temporary = inspect
    ? [{ id: "inspection", rect: { x: 195, y: 90, width: 70, height: 70 } }]
    : [];
  const [left, right] = await Promise.all([
    interview.capture({ ...shot, temporary }),
    interview.capture(reverse),
  ]);
  return [captured(left), captured(right)] as const;
}

function expectSameGuest(
  left: ReturnType<typeof captured>,
  right: ReturnType<typeof captured>,
): void {
  for (const result of [left, right]) {
    expect(result.answers[0]).toMatchObject({
      object: { source: { kind: "authored", documentId: "interview", objectId: "guest" } },
    });
  }
  expect(left.state.occurrenceId).toBe("shot");
  expect(right.state.occurrenceId).toBe("reverse-shot");
  expect(left.state.clocks).toEqual(right.state.clocks);
  expect(left.views.map(({ id }) => id)).toEqual(["camera-a", "inspection"]);
  expect(right.views[0]?.id).toBe("camera-b");
  expect(left.views[0]?.svg).not.toBe(right.views[0]?.svg);
}

test("two placements observe the same authored character at the same world instant", async () => {
  const interview = createInterview(interviewSource, sequence);
  interview.reopen(JSON.parse(JSON.stringify(interview.save())));
  const original = interview.save();
  interview.execution.advanceTo(1);
  const [left, right] = await capturePair(interview, true);
  expectSameGuest(left, right);
  expect(interview.activeCamera()).toBe("camera-a");
  expect(interview.save()).toEqual(original);

  const picked = left.answers[0]?.object?.source;
  assert(picked?.kind === "authored");
  interview.move(picked.objectId, { x: 1.2, y: 1.2, z: 0 });
  const [moved, movedReverse] = await capturePair(interview);
  expect(moved.answers[1]).toMatchObject({ bounds: { x: 227 } });
  expect(movedReverse.answers.slice(1)).toEqual(moved.answers.slice(1));
  expect(left.answers[1]).toMatchObject({ bounds: { x: 217 } });

  interview.camera("reverse-shot", "camera-a");
  expect(captured(await interview.capture(reverse)).views[0]?.id).toBe("camera-a");
  expect(captured(await interview.capture(shot)).views).toEqual(moved.views);
  interview.undo();
  interview.undo();
  expect(interview.save()).toEqual(original);
  interview.execution.dispose();
});

test("fractional parent times can capture the same established source instant", async () => {
  const interview = createInterview(interviewSource, sequence);
  interview.execution.advanceTo(0.6);
  const before = interview.execution.readClock();
  const [left, right] = await Promise.all([
    interview.capture({ ...shot, parentSeconds: 0.6 }),
    interview.capture({ ...reverse, parentSeconds: 5.1 }),
  ]);
  for (const result of [captured(left), captured(right)]) {
    expect(result.state.clocks).toEqual([before]);
    expect(result.answers[0]?.object?.source).toEqual({
      kind: "authored",
      documentId: "interview",
      objectId: "guest",
    });
  }
  expect(await interview.capture({ ...reverse, parentSeconds: 5.11 })).toEqual({
    status: "unsupported",
    capability: "historical-state",
  });
  expect(interview.execution.readClock()).toEqual(before);
  interview.execution.advanceTo(2);
  expect(await interview.capture({ ...shot, parentSeconds: 2 })).toEqual({
    status: "unsupported",
    capability: "historical-state",
  });
  interview.execution.dispose();
});

test("the screen clock pauses and seeks while the visitor advances, and cuts sample without replay", async () => {
  const cinema = createCinema(cinemaSource);
  const original = cinema.save();
  cinema.execution.advanceTo(0.25);
  const early = cinema.stats();
  cinema.execution.setPaused("screen", true);
  cinema.execution.advanceTo(0.4);
  expect(cinema.frame()).toMatchObject({ clock: { seconds: 0.25 }, value: { index: 6 } });
  const moving = cinema.stats().visitor;
  assert(moving && early.visitor);
  expect(moving.y).toBeGreaterThan(early.visitor.y);
  cinema.execution.seekClock("screen", 2.1875);
  cinema.execution.advanceTo(0.6);
  cinema.updateScreen();
  const beforeCapture = cinema.stats();
  const current = captured(await cinema.capture());
  expect(current.state.clocks).toEqual([
    { instanceId: "cinema", clockId: "world", seconds: 0.6 },
    { instanceId: "cinema", clockId: "screen", seconds: 2.1875 },
  ]);
  expect(current.views[0]?.svg).toContain("#c06040");
  expect(current.answers[0]).toMatchObject({
    object: { source: { kind: "authored", documentId: "cinema", objectId: "visitor" } },
  });
  expect(beforeCapture.steps).toBe(36);
  const cut = { sourceStart: 2, duration: 1 };
  const first = cinema.sampleCut({ ...cut, parentStart: 0 }, 0.25);
  const repeat = cinema.sampleCut({ ...cut, parentStart: 10 }, 10.25);
  if (!first || !repeat) {
    throw new Error("Expected both cuts to sample the film");
  }
  expect(first).toMatchObject({ clock: { seconds: 2.25 }, value: { index: 54 } });
  expect(first).toEqual(repeat);
  expect(cinema.stats()).toEqual(beforeCapture);
  expect(cinema.stats().events).toBe(1);
  expect(cinema.save()).toEqual(original);
  cinema.dispose();
});
