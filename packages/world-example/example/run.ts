import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { createCinema, createInterview, openSequenceSource } from "../src";
import type { Observation } from "@canvas-ir/observation";

const [interviewSource, cinemaSource, sequenceSource] = await Promise.all([
  Bun.file(new URL("../../world-document/fixtures/interview.world", import.meta.url)).text(),
  Bun.file(new URL("../fixtures/cinema.world", import.meta.url)).text(),
  Bun.file(new URL("../fixtures/interview.sequence", import.meta.url)).text(),
]);

const output = Bun.argv[2];
if (output) {
  await mkdir(output, { recursive: true });
}

async function show(
  label: string,
  result: Observation,
): Promise<Extract<Observation, { status: "ready" }>> {
  if (result.status !== "ready") {
    throw new Error(`${label}: ${result.status}`);
  }
  console.log(label, {
    state: result.state,
    answers: result.answers,
    views: result.views.map(({ id }) => id),
  });
  if (output) {
    for (const view of result.views) {
      await Bun.write(join(output, `${label}-${view.id}.svg`), view.svg);
    }
  }
  return result;
}

const interview = createInterview(interviewSource, openSequenceSource(sequenceSource));
try {
  interview.reopen(JSON.parse(JSON.stringify(interview.save())));
  interview.execution.advanceTo(1);
  const shot = await show(
    "interview-shot",
    await interview.capture({
      occurrenceId: "shot",
      parentSeconds: 1,
      entityId: "guest",
      temporary: [{ id: "inspection", rect: { x: 195, y: 90, width: 70, height: 70 } }],
    }),
  );
  await show(
    "interview-reverse",
    await interview.capture({
      occurrenceId: "reverse-shot",
      parentSeconds: 5.5,
      entityId: "guest",
    }),
  );
  const picked = shot.answers[0]?.object?.source;
  if (picked?.kind !== "authored") {
    throw new Error("Expected a character from the authored scene");
  }
  interview.move(picked.objectId, { x: 1.2, y: 1.2, z: 0 });
  interview.camera("reverse-shot", "camera-a");
  await show(
    "interview-edited",
    await interview.capture({
      occurrenceId: "reverse-shot",
      parentSeconds: 5.5,
      entityId: "guest",
    }),
  );
  interview.undo();
  interview.undo();
} finally {
  interview.execution.dispose();
}

const cinema = createCinema(cinemaSource);
try {
  cinema.execution.advanceTo(0.25);
  cinema.execution.setPaused("screen", true);
  cinema.execution.advanceTo(0.4);
  cinema.execution.seekClock("screen", 2.1875);
  cinema.execution.advanceTo(0.6);
  cinema.updateScreen();
  await show("cinema", await cinema.capture());
  const cut = { sourceStart: 2, duration: 1 };
  console.log(
    "Repeated cut",
    cinema.sampleCut({ ...cut, parentStart: 0 }, 0.25),
    cinema.sampleCut({ ...cut, parentStart: 10 }, 10.25),
    cinema.stats(),
  );
} finally {
  cinema.dispose();
}
