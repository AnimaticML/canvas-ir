import { expect, test } from "bun:test";
import { FaceLoad } from "../src/motion/face-load";

test("face toggle changes share the loader and reuse the owned tracker", async () => {
  let resolveTracker!: (tracker: object) => void;
  const deferred = new Promise<object>((resolve) => {
    resolveTracker = resolve;
  });
  let calls = 0;
  const faces = new FaceLoad(() => {
    calls += 1;
    return deferred;
  });
  const first = faces.look(true);
  await faces.look(false);
  const second = faces.look(true);
  expect(second).toBe(first);
  expect(calls).toBe(1);
  const tracker = {};
  await faces.look(false);
  resolveTracker(tracker);
  await first;
  expect(faces.wanted).toBe(false);
  expect(faces.tracker).toBe(tracker);
  await faces.look(true);
  expect(faces.tracker).toBe(tracker);
  expect(faces.wanted).toBe(true);
  expect(calls).toBe(1);
});

test("face loading reports a rejection and retries on re-enable", async () => {
  let calls = 0;
  const tracker = {};
  const faces = new FaceLoad(() => {
    calls += 1;
    return calls === 1 ? Promise.reject(new Error("Model unavailable")) : Promise.resolve(tracker);
  });
  await faces.look(true);
  expect(faces.error).toBe("Model unavailable");
  expect(faces.loading).toBe(false);
  await faces.look(false);
  await faces.look(true);
  expect(faces.error).toBeUndefined();
  expect(faces.tracker).toBe(tracker);
});
