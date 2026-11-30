import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { IDENTITY, Scene, toSVG } from "canvas-ir";
import { SceneObserver } from "@canvas-ir/observation";
import type { ObservationState } from "@canvas-ir/observation";
import { request, scene as example } from "../example/scene";

const state: ObservationState = {
  instanceId: "instance",
  occurrenceId: "shot",
  coordinateSpace: "canvas",
  clocks: [{ clockId: "world", seconds: 0 }],
  revision: 0,
};

test("captures two crops and resolves picks on the same snapshot without altering the scene", async () => {
  const scene = new Scene(example.document);
  const original = scene.document;
  const observer = new SceneObserver(scene, { readState: () => state });
  const result = await observer.capture(request);
  expect(result.status).toBe("ready");
  if (result.status !== "ready") {
    throw new Error(result.status);
  }
  const item = original.ops[0];
  assert(item);
  const source = { kind: "programmatic", objectId: item.id } as const;
  expect(result.answers).toEqual(
    request.views.map(({ id }) => ({
      kind: "pick",
      viewId: id,
      scenePoint: { x: 40, y: 30 },
      object: { runtimeId: source.objectId, source },
    })),
  );
  expect(result.views[0]?.svg).toContain("M30 20");
  expect(result.views[1]?.svg).toContain("matrix(1 0 0 1 -25 -15)");
  expect(scene.document).toEqual(original);
  expect(await observer.capture({ ...request, stateToken: result.stateToken })).toMatchObject({
    status: "ready",
  });
  expect(observer.isolatedProbe()).toEqual({ status: "unsupported", capability: "isolated-probe" });
  observer.dispose();
});

test("marks a capture stale when live geometry changes during asynchronous rendering", async () => {
  const scene = new Scene(example.document);
  const initial = scene.document.ops[0];
  assert(initial);
  const gate = Promise.withResolvers<undefined>();
  const observer = new SceneObserver(scene, {
    readState: () => state,
    render: async (document, options) => {
      await gate.promise;
      return toSVG(document, options);
    },
  });
  const capturing = observer.capture(request);
  scene.setTransform(initial.id, { ...IDENTITY, e: 20 });
  gate.resolve(undefined);
  expect(await capturing).toMatchObject({ status: "stale" });
  expect(await observer.capture({ ...request, stateToken: "old" })).toMatchObject({
    status: "unsupported",
    capability: "historical-state",
  });
  observer.dispose();
});

test("reports pending when the host has no established state", async () => {
  const observer = new SceneObserver(example, { readState: () => null });
  expect(await observer.capture(request)).toMatchObject({ status: "pending" });
  observer.dispose();
});
