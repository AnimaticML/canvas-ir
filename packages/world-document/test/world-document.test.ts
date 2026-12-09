import { expect, test } from "bun:test";
import { ChangeBuilder, DiagnosticError, invertChanges } from "ml-collab-codec";
import type { Result } from "ml-collab-codec";
import {
  applyWorldChanges,
  moveEntity,
  openWorldJson,
  openWorldSource,
  projectWorld,
  setViewCamera,
  validateWorldCandidate,
  worldToJson,
  worldToSource,
} from "@canvas-ir/world-document";

const interview = await Bun.file(new URL("../fixtures/interview.world", import.meta.url)).text();

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new DiagnosticError(result.diagnostics);
  }
  return result.value;
}

test("round-trips tagged source through the Codec table and JSON with forward references", () => {
  const original = unwrap(openWorldSource(interview));
  const saved: unknown = JSON.parse(JSON.stringify(worldToJson(original)));
  const reopened = unwrap(openWorldJson(saved));
  expect(worldToJson(reopened)).toEqual(worldToJson(original));
  expect(worldToJson(unwrap(openWorldSource(worldToSource(reopened))))).toEqual(
    worldToJson(original),
  );

  const projected = unwrap(projectWorld(reopened));
  expect(projected.id).toBe("interview");
  expect(projected.space).toBe("3d");
  expect(projected.entities.get("guest")).toMatchObject({
    parentId: "table",
    resourceId: "person-model",
    worldPosition: { x: 1, y: 1.2, z: 0 },
  });
  expect(projected.resources.get("person-model")).toBe("assets/person.glb");
  expect(projected.cameras.get("camera-a")?.targetId).toBe("guest");
  expect(projected.views.get("reverse-shot")?.cameraId).toBe("camera-b");
});

test("reopens two views of the same character and saves an independent camera edit", () => {
  const source = interview.replace('id="camera-b" target="host"', 'id="camera-b" target="guest"');
  const original = unwrap(openWorldSource(source));
  const reopened = unwrap(openWorldJson(JSON.parse(JSON.stringify(worldToJson(original)))));
  const before = unwrap(projectWorld(reopened));

  expect(before.views.get("shot")).toEqual({ id: "shot", cameraId: "camera-a" });
  expect(before.views.get("reverse-shot")).toEqual({
    id: "reverse-shot",
    cameraId: "camera-b",
    cameraOverrideId: "camera-b",
  });
  expect(before.cameras.get("camera-a")?.targetId).toBe("guest");
  expect(before.cameras.get("camera-b")?.targetId).toBe("guest");
  expect(before.entities.get("guest")).toMatchObject({ id: "guest", kind: "person" });

  const edit = new ChangeBuilder(reopened, { replica: "editor", seq: 1 });
  setViewCamera(edit, "shot", "camera-b");
  const edited = applyWorldChanges(reopened, edit.changes);
  const savedEdit = unwrap(openWorldJson(JSON.parse(JSON.stringify(worldToJson(edited)))));
  const after = unwrap(projectWorld(savedEdit));

  expect(after.views).toEqual(
    new Map(before.views).set("shot", {
      id: "shot",
      cameraId: "camera-b",
      cameraOverrideId: "camera-b",
    }),
  );
  expect(after.cameras).toEqual(before.cameras);
  expect(after.entities).toEqual(before.entities);
  expect(worldToJson(applyWorldChanges(edited, invertChanges(edit.changes)))).toEqual(
    worldToJson(reopened),
  );
});

test("staging affects both views, a camera override affects one, and Codec operations undo both", () => {
  const original = unwrap(openWorldSource(interview));
  const staging = new ChangeBuilder(original, { replica: "editor", seq: 1 });
  moveEntity(staging, "table", { x: 2, y: 1, z: 3 });
  const staged = applyWorldChanges(original, staging.changes);
  const scene = unwrap(projectWorld(staged));
  expect(
    [...scene.views.values()].map(({ cameraId }) => {
      const camera = scene.cameras.get(cameraId);
      return camera && scene.entities.get(camera.targetId)?.worldPosition;
    }),
  ).toEqual([
    { x: 3, y: 2.2, z: 3 },
    { x: 1, y: 2.2, z: 3 },
  ]);

  const local = new ChangeBuilder(staged, { replica: "editor", seq: 2 });
  setViewCamera(local, "reverse-shot");
  const edited = applyWorldChanges(staged, local.changes);
  const editedScene = unwrap(projectWorld(edited));
  expect(editedScene.views.get("shot")).toEqual({ id: "shot", cameraId: "camera-a" });
  expect(editedScene.views.get("reverse-shot")).toEqual({
    id: "reverse-shot",
    cameraId: "camera-a",
  });
  expect(editedScene.entities).toEqual(scene.entities);
  expect(editedScene.cameras).toEqual(scene.cameras);

  const undoLocal = applyWorldChanges(edited, invertChanges(local.changes));
  expect(worldToJson(undoLocal)).toEqual(worldToJson(staged));
  expect(worldToJson(applyWorldChanges(undoLocal, invertChanges(staging.changes)))).toEqual(
    worldToJson(original),
  );
});

test("a 2D placement can use an explicit coordinate origin independent of containment", () => {
  const source = `<world id="board" version="1" space="2d">
    <entity id="group" kind="group" position.x="10" position.y="20">
      <entity id="card" kind="card" relative-to="anchor" position.x="1" position.y="2">
        <script type="application/json">{"parameters":{"faceUp":true,"labels":["intro"]}}</script>
      </entity>
    </entity>
    <entity id="anchor" kind="anchor" position.x="3" position.y="4" />
  </world>`;
  const table = unwrap(openWorldSource(source));
  expect(unwrap(projectWorld(table)).entities.get("card")).toMatchObject({
    parentId: "group",
    relativeTo: "anchor",
    parameters: { faceUp: true, labels: ["intro"] },
    worldPosition: { x: 4, y: 6 },
  });
  const edit = new ChangeBuilder(table, { replica: "editor", seq: 1 });
  moveEntity(edit, "card", { x: 1, y: 2, z: 0 });
  expect(() => applyWorldChanges(table, edit.changes)).toThrow(/card\.position\.z/);
  expect(validateWorldCandidate(edit.current())).toContain("A 2D position");
  expect(unwrap(projectWorld(table)).entities.get("card")?.worldPosition).toEqual({ x: 4, y: 6 });
});

test("upgrades versions 1 and 2 and rejects an unknown schema version", () => {
  const table = unwrap(openWorldSource(interview));
  const saved = worldToJson(table);
  expect(saved).toMatchObject({ schemaVersion: "3", root: { props: { version: "3" } } });
  const first = {
    ...saved,
    schemaVersion: "1",
    root: { ...saved.root, props: { ...saved.root.props, version: "1" } },
  };
  expect(worldToJson(unwrap(openWorldJson(first)))).toEqual(saved);
  const second = {
    ...saved,
    schemaVersion: "2",
    root: { ...saved.root, props: { ...saved.root.props, version: "2" } },
  };
  expect(worldToJson(unwrap(openWorldJson(second)))).toEqual(saved);
  const badVersion = openWorldJson({ ...saved, schemaVersion: "4" });
  expect(badVersion).toMatchObject({
    ok: false,
    diagnostics: [{ code: "invalidValue" }],
  });
  expect(badVersion.diagnostics[0]?.message).toContain("expected canvas-ir.world@3");
  expect(openWorldSource(interview.replace('version="1"', 'version="4"')).ok).toBe(false);
});

test("diagnoses dangling or mistyped references and placement cycles", () => {
  const missing = openWorldSource(
    interview.replace('resource="person-model"', 'resource="absent"'),
  );
  expect(missing).toMatchObject({
    ok: false,
    diagnostics: [
      {
        code: "danglingReference",
        path: "host.resource",
        message: 'Expected a resource with id "absent"',
      },
    ],
  });
  const wrongKind = openWorldSource(interview.replace('camera="camera-b"', 'camera="guest"'));
  expect(wrongKind).toMatchObject({
    ok: false,
    diagnostics: [
      {
        code: "danglingReference",
        path: "reverse-shot.camera",
        message: 'Expected a camera with id "guest"',
      },
    ],
  });
  const cycle = openWorldSource(
    interview.replace('id="table" kind=', 'id="table" relative-to="host" kind='),
  );
  expect(cycle).toMatchObject({
    ok: false,
    diagnostics: [{ code: "cycleDetected" }],
  });
  expect(cycle.diagnostics[0]?.message).toContain("host → table");
});

test("version 2 pins components and resource revisions", () => {
  const source = `<world id="pins" version="2" space="3d">
    <component id="wall-pin" name="demo.wall" declaration="1.2.0" implementation="1.2.3" />
    <resource id="brick" uri="assets/brick.glb" revision="sha256-abc" />
    <entity id="wall" kind="wall" component="wall-pin" resource="brick" position.x="0" position.y="0" />
  </world>`;
  const world = unwrap(projectWorld(unwrap(openWorldSource(source))));
  expect(world.entities.get("wall")?.componentId).toBe("wall-pin");
  expect(world.components.get("wall-pin")).toEqual({
    id: "wall-pin",
    name: "demo.wall",
    declaration: "1.2.0",
    implementation: "1.2.3",
  });
  expect(world.resourceRevisions.get("brick")).toBe("sha256-abc");
  expect(
    openWorldSource(source.replace('component="wall-pin"', 'component="brick"')),
  ).toMatchObject({
    ok: false,
    diagnostics: [{ code: "danglingReference", path: "wall.component" }],
  });
  expect(openWorldSource(source.replace('declaration="1.2.0"', 'declaration="latest"')).ok).toBe(
    false,
  );
});
