import { expect, test } from "bun:test";
import { DepthInterview } from "../src/interview-depth";
import { openSequenceSource } from "../src/sequence";

const source = await Bun.file(
  new URL("../../world-document/fixtures/interview.world", import.meta.url),
).text();

const sequence = openSequenceSource(
  await Bun.file(new URL("../fixtures/interview.sequence", import.meta.url)).text(),
);

const shot = { occurrenceId: "shot", parentSeconds: 0.6, entityId: "guest" };

const reverse = { occurrenceId: "reverse-shot", parentSeconds: 5.1, entityId: "guest" };

const guest = { kind: "authored", documentId: "interview", objectId: "guest" } as const;

function ready(result: ReturnType<DepthInterview["capture"]>) {
  if (result.status !== "ready") {
    throw new Error(`Expected depth capture, got "${result.status}"`);
  }
  return result;
}

function pair(interview: DepthInterview) {
  return [ready(interview.capture(shot)), ready(interview.capture(reverse))] as const;
}

function expectSameSource(left: ReturnType<typeof ready>, right: ReturnType<typeof ready>): void {
  expect(left).toMatchObject({
    cameraId: "camera-a",
    pickedSource: guest,
    state: { occurrenceId: "shot", revision: 0 },
  });
  expect(right).toMatchObject({
    cameraId: "camera-b",
    pickedSource: guest,
    state: { occurrenceId: "reverse-shot", revision: 0 },
  });
  expect(left.state.clock).toEqual(right.state.clock);
}

test("two virtual cameras pick one authored subject and only the edited camera changes projection", () => {
  const interview = new DepthInterview(source, sequence);
  let steps = 0;
  interview.execution.registerSimulation("test-physics", {
    hz: 60,
    step: () => {
      steps += 1;
    },
  });
  interview.execution.advanceTo(0.6);
  const clock = interview.execution.readClock();
  expect(steps).toBe(36);
  const original = interview.save();
  const [left, right] = pair(interview);
  expectSameSource(left, right);
  expect(left.state.clock).toEqual(clock);
  expect(interview.save()).toEqual(original);
  expect(interview.revision).toBe(0);
  expect(interview.execution.readClock()).toEqual(clock);
  expect(steps).toBe(36);

  interview.moveCamera("camera-a", { x: -1.25, y: 1.5, z: 1.5 });
  const edited = interview.save();
  const [closer, untouched] = pair(interview);
  expect(closer.pickedSource).toEqual(guest);
  expect(closer.bounds.width).toBeGreaterThan(left.bounds.width * 1.3);
  expect(closer.bounds.height).toBeGreaterThan(left.bounds.height * 1.3);
  expect(untouched.bounds).toEqual(right.bounds);
  expect(interview.save()).toEqual(edited);
  expect(interview.revision).toBe(1);
  expect(interview.execution.readClock()).toEqual(clock);
  expect(steps).toBe(36);
  interview.dispose();
});
