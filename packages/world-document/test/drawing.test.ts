import { expect, test } from "bun:test";
import { RecordingContext, serializeDocument } from "canvas-ir";
import type { FillOp, IRDocument } from "canvas-ir";
import {
  ChangeBuilder,
  DiagnosticError,
  invertChanges,
  isConflict,
  transformPair,
} from "ml-collab-codec";
import type { Result, Table } from "ml-collab-codec";
import {
  applyWorldChanges,
  drawingJson,
  insertDrawing,
  insertDrawingOp,
  openWorldJson,
  openWorldSource,
  projectWorld,
  removeDrawingNode,
  setDrawingOp,
  worldSchema,
  worldToJson,
  worldToSource,
} from "@canvas-ir/world-document";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new DiagnosticError(result.diagnostics);
  }
  return result.value;
}

function sketch(): IRDocument {
  const ctx = new RecordingContext();
  ctx.beginGroup({ id: "sketch", meta: { source: "drawn" } });
  ctx.fillStyle = "#e33";
  ctx.fillRect(0, 0, 40, 20);
  ctx.beginGroup({ id: "sketch/arrow", meta: { connector: { from: "a", to: "b" } } });
  ctx.strokeStyle = "#333";
  ctx.beginPath();
  ctx.moveTo(0, 30);
  ctx.lineTo(60, 30);
  ctx.stroke();
  ctx.endGroup();
  ctx.endGroup();
  const drawing = ctx.getDocument();
  // Element IDs are world-unique, so the host resolves them under the root first.
  return {
    ...drawing,
    ops: drawing.ops.map((op, index) => ({ ...op, id: `sketch/op${String(index)}` })),
  };
}

function board(drawing: IRDocument, packed = false): Table {
  return unwrap(
    openWorldJson({
      schemaId: worldSchema.id,
      schemaVersion: worldSchema.version,
      root: {
        tag: "world",
        id: "board",
        props: { version: "3", space: "2d", units: "px", y: "down" },
        content: [
          {
            tag: "entity",
            id: "drawing:sketch",
            props: {
              kind: "drawing",
              position: { x: 0, y: 0 },
              ...(packed ? { parameters: { document: serializeDocument(drawing) } } : {}),
            },
            content: packed ? [] : [drawingJson("drawing:sketch/ir", drawing)],
          },
        ],
      },
    }),
  );
}

function drawingOf(table: Table): IRDocument {
  return unwrap(projectWorld(table)).drawings.get("drawing:sketch/ir")?.document as IRDocument;
}

test("a native drawing round-trips through JSON and tagged source", () => {
  const drawing = sketch();
  const table = board(drawing);
  const world = unwrap(projectWorld(table));
  expect(world).toMatchObject({ units: "px", y: "down" });
  expect(world.entities.get("drawing:sketch")?.drawingId).toBe("drawing:sketch/ir");
  expect(drawingOf(table)).toEqual(drawing);
  const reopened = unwrap(openWorldSource(worldToSource(table)));
  expect(worldToJson(reopened)).toEqual(worldToJson(table));
});

function recolor(table: Table, replica: string, paint: string) {
  const edit = new ChangeBuilder(table, { replica, seq: 1 });
  const op = drawingOf(table).ops[0] as FillOp;
  setDrawingOp(edit, { ...op, paint });
  return edit.changes;
}

function moveArrow(table: Table, replica: string) {
  const edit = new ChangeBuilder(table, { replica, seq: 1 });
  const arrow = drawingOf(table).ops[1];
  if (!arrow) {
    throw new Error("Missing arrow");
  }
  setDrawingOp(edit, { ...arrow, transform: { a: 1, b: 0, c: 0, d: 1, e: 5, f: 5 } });
  return edit.changes;
}

test("concurrent edits to different operations merge, unlike a packed drawing", () => {
  const table = board(sketch());
  const recolored = recolor(table, "a", "#00f");
  const moved = moveArrow(table, "b");
  const pair = transformPair(recolored, moved);
  if (isConflict(pair)) {
    throw new Error(pair.detail);
  }
  const merged = applyWorldChanges(applyWorldChanges(table, recolored), pair.b);
  expect(worldToJson(merged)).toEqual(
    worldToJson(applyWorldChanges(applyWorldChanges(table, moved), pair.a)),
  );
  const [fill, arrow] = drawingOf(merged).ops;
  expect(fill).toMatchObject({ paint: "#00f" });
  expect(arrow?.transform).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 5, f: 5 });

  const packed = board(sketch(), true);
  const write = (replica: string, drawing: IRDocument) =>
    new ChangeBuilder(packed, { replica, seq: 1 }).set("drawing:sketch", "parameters", {
      document: serializeDocument(drawing),
    }).changes;
  const original = sketch();
  const recoloredDrawing = {
    ...original,
    ops: original.ops.map((op, i) => (i ? op : { ...op, paint: "#00f" })),
  };
  const movedDrawing = {
    ...original,
    ops: original.ops.map((op, i) =>
      i ? { ...op, transform: { a: 1, b: 0, c: 0, d: 1, e: 5, f: 5 } } : op,
    ),
  };
  expect(isConflict(transformPair(write("a", recoloredDrawing), write("b", movedDrawing)))).toBe(
    true,
  );
});

test("inserting and removing an operation is one undoable change", () => {
  const table = board(sketch());
  const [fill] = drawingOf(table).ops;
  const edit = new ChangeBuilder(table, { replica: "a", seq: 1 });
  insertDrawingOp(
    edit,
    { drawingId: "drawing:sketch/ir", index: 1 },
    { ...(fill as FillOp), id: "sketch/extra" },
  );
  removeDrawingNode(edit, "sketch/op0");
  const next = applyWorldChanges(table, edit.changes);
  expect(drawingOf(next).ops.map(({ id }) => id)).toEqual(["sketch/extra", "sketch/op1"]);
  const undone = applyWorldChanges(next, invertChanges(edit.changes));
  expect(worldToJson(undone)).toEqual(worldToJson(table));
});

test("a drawing can be added to an entity as an edit", () => {
  const empty = board(sketch(), true);
  const edit = new ChangeBuilder(empty, { replica: "a", seq: 1 });
  insertDrawing(edit, { entityId: "drawing:sketch", drawingId: "drawing:sketch/ir" }, sketch());
  expect(drawingOf(applyWorldChanges(empty, edit.changes))).toEqual(sketch());
});

test("invalid drawings and misplaced elements are diagnosed", () => {
  const table = board(sketch());
  const source = worldToSource(table);
  const dangling = openWorldSource(source.replace('group="sketch/arrow"', 'group="nowhere"'));
  expect(dangling).toMatchObject({ ok: false, diagnostics: [{ code: "invalidValue" }] });
  const loose = openWorldSource(
    '<world id="w" version="2" space="2d"><op id="x" kind="clear" /></world>',
  );
  expect(loose).toMatchObject({ ok: false, diagnostics: [{ code: "invalidNesting" }] });
});

test("undeclared elements are preserved and reported", () => {
  const source =
    '<world id="w" version="2" space="2d" profile="demo@1"><gizmo id="g" level="3"><part /></gizmo></world>';
  const table = unwrap(openWorldSource(source));
  const world = unwrap(projectWorld(table));
  expect([...world.opaque.values()]).toEqual([{ id: "g", tag: "gizmo" }]);
  expect(world.profile).toBe("demo@1");
  expect(worldToSource(unwrap(openWorldSource(worldToSource(table))))).toBe(worldToSource(table));
  expect(worldToSource(table)).toContain('<gizmo id="g" level="3"><part /></gizmo>');
});

test("an unrelated edit survives undoing another one", () => {
  const table = board(sketch());
  const restyle = recolor(table, "board", "#0a0");
  const restyled = applyWorldChanges(table, restyle);
  const move = new ChangeBuilder(restyled, { replica: "editor", seq: 1 });
  move.set("drawing:sketch", "position", { x: 1, y: 2 });
  const moved = applyWorldChanges(restyled, move.changes);
  const undone = unwrap(projectWorld(applyWorldChanges(moved, invertChanges(restyle))));
  expect(undone.entities.get("drawing:sketch")?.position).toEqual({ x: 1, y: 2 });
  expect(undone.drawings.get("drawing:sketch/ir")?.document).toEqual(sketch());
});
