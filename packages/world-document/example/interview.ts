import assert from "node:assert/strict";
import { ChangeBuilder, DiagnosticError, invertChanges } from "ml-collab-codec";
import type { Result } from "ml-collab-codec";
import {
  applyWorldChanges,
  moveEntity,
  openWorldJson,
  openWorldSource,
  projectWorld,
  setViewCamera,
  worldToJson,
  worldToSource,
} from "@canvas-ir/world-document";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new DiagnosticError(result.diagnostics);
  }
  return result.value;
}

const source = await Bun.file(new URL("../fixtures/interview.world", import.meta.url)).text();

const original = unwrap(openWorldSource(source));

const saved = JSON.stringify(worldToJson(original));

const reopened = unwrap(openWorldJson(JSON.parse(saved)));
assert.equal(worldToSource(reopened), worldToSource(original));

function shots(table: typeof original) {
  const scene = unwrap(projectWorld(table));
  return Array.from(scene.views.values(), (view) => {
    const camera = scene.cameras.get(view.cameraId);
    const tablePosition = scene.entities.get("table")?.worldPosition;
    assert(camera && tablePosition);
    return { view: view.id, camera: camera.id, tablePosition };
  });
}

const staging = new ChangeBuilder(reopened, { replica: "interview-example", seq: 1 });
moveEntity(staging, "table", { x: 1, y: 0, z: 0 });
const staged = applyWorldChanges(reopened, staging.changes);
console.log("Shared staging edit", shots(staged));

const local = new ChangeBuilder(staged, { replica: "interview-example", seq: 2 });
setViewCamera(local, "reverse-shot", "camera-a");
const edited = applyWorldChanges(staged, local.changes);
console.log("Reverse-shot camera edit", shots(edited));

const undone = applyWorldChanges(
  applyWorldChanges(edited, invertChanges(local.changes)),
  invertChanges(staging.changes),
);
assert.deepEqual(shots(undone), shots(original));
assert.deepEqual(worldToJson(undone), worldToJson(original));
console.log("Undo restored original staging and cameras");
