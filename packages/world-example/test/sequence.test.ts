import { expect, test } from "bun:test";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import type { Observation } from "@canvas-ir/observation";
import { createInterview } from "../src";
import {
  openSequenceJson,
  openSequenceSource,
  sequenceToSource,
  shotRanges,
} from "../src/sequence";

const [worldSource, sequenceSource] = await Promise.all([
  Bun.file(new URL("../../world-document/fixtures/interview.world", import.meta.url)).text(),
  Bun.file(new URL("../fixtures/interview.sequence", import.meta.url)).text(),
]);

function world() {
  const opened = openWorldSource(worldSource);
  const projected = opened.ok ? projectWorld(opened.value) : opened;
  if (!projected.ok) {
    throw new Error("World does not open");
  }
  return projected.value;
}

function ready(result: Observation) {
  if (result.status !== "ready") {
    throw new Error(`Expected capture, got ${result.status}`);
  }
  return result;
}

test("the shot ranges are saved in a sequence that reopens with its identities", () => {
  const sequence = openSequenceSource(sequenceSource);
  const reopened = openSequenceJson(JSON.parse(JSON.stringify(sequence.model)));
  expect(reopened.id).toBe("interview-cut");
  expect(reopened.worldId).toBe("interview");
  expect(reopened.shots).toEqual(sequence.shots);
  expect(openSequenceSource(sequenceToSource(reopened)).shots).toEqual(sequence.shots);
  expect(Object.fromEntries(shotRanges(reopened, world()))).toEqual({
    shot: { parentStart: 0, sourceStart: 0, duration: 2 },
    "reverse-shot": { parentStart: 5, sourceStart: 0.5, duration: 2 },
  });
});

test("an interview cut by the reopened sequence keeps source and occurrence identity", async () => {
  const saved: unknown = JSON.parse(JSON.stringify(openSequenceSource(sequenceSource).model));
  const interview = createInterview(worldSource, openSequenceJson(saved));
  interview.reopen(JSON.parse(JSON.stringify(interview.save())));
  interview.execution.advanceTo(1);
  const [left, right] = await Promise.all([
    interview.capture({ occurrenceId: "shot", parentSeconds: 1, entityId: "guest" }),
    interview.capture({ occurrenceId: "reverse-shot", parentSeconds: 5.5, entityId: "guest" }),
  ]);
  for (const [result, occurrenceId] of [
    [ready(left), "shot"],
    [ready(right), "reverse-shot"],
  ] as const) {
    expect(result.state.occurrenceId).toBe(occurrenceId);
    expect(result.answers[0]?.object?.source).toEqual({
      kind: "authored",
      documentId: "interview",
      objectId: "guest",
    });
  }
  interview.execution.dispose();
});

test("a sequence reports the wrong World, a missing view and a view placed twice", () => {
  const edit = (from: string, to: string) => openSequenceSource(sequenceSource.replace(from, to));
  expect(() => shotRanges(edit('world="interview"', 'world="cinema"'), world())).toThrow(
    'Sequence "interview-cut" cuts "cinema", not "interview"',
  );
  expect(() => shotRanges(edit('view="reverse-shot"', 'view="close-up"'), world())).toThrow(
    'Shot "answer" places a missing view "close-up"',
  );
  expect(() => shotRanges(edit('view="reverse-shot"', 'view="shot"'), world())).toThrow(
    'Shot "answer" places view "shot" a second time',
  );
  expect(() => edit('duration="2"', 'duration="0"')).toThrow();
});
