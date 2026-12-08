import { parseDocument } from "canvas-ir";
import type { Group, IRDocument, JsonValue, Op } from "canvas-ir";
import { DiagnosticError } from "ml-collab-codec";
import type { ChangeBuilder, JsonObject, Table, TableNode } from "ml-collab-codec";

/**
 * A native drawing is a `drawing` element whose children are the drawing's
 * groups and operations, one element each, in Canvas IR order. Element IDs
 * are the Canvas IR IDs, so they must be unique across the world: a host
 * resolves them first (for example with `groupMemberId`).
 */
interface DrawingNode {
  readonly tag: string;
  readonly id: string;
  readonly props: JsonObject;
}

function json(value: unknown): JsonObject {
  return JSON.parse(JSON.stringify(value)) as JsonObject;
}

function groupNode({ id, ...props }: Group): DrawingNode {
  return { tag: "group", id, props: json(props) };
}

function opNode({ id, ...props }: Op): DrawingNode {
  return { tag: "op", id, props: json(props) };
}

function drawingChildren(drawing: IRDocument): DrawingNode[] {
  return [...(drawing.groups ?? []).map(groupNode), ...drawing.ops.map(opNode)];
}

/** The JSON model node for a drawing, to place in an entity's content. */
export function drawingJson(id: string, drawing: IRDocument) {
  return {
    tag: "drawing",
    id,
    props: {},
    content: drawingChildren(drawing).map((node) => ({ ...node, content: [] })),
  };
}

/** Read a `drawing` row as a Canvas IR document. Throws when it is not a valid drawing. */
export function drawingFromRows(table: Table, row: TableNode): IRDocument {
  const groups: Group[] = [];
  const ops: unknown[] = [];
  for (const id of row.children) {
    const child = table.get(id);
    if (child?.tag === "group") {
      groups.push({
        id,
        ...(child.props as { parent?: string; meta?: Record<string, JsonValue> }),
      });
    } else if (child?.tag === "op") {
      ops.push({ id, ...child.props });
    }
  }
  return parseDocument({ version: 1, ops, ...(groups.length ? { groups } : {}) });
}

function requireTag(builder: ChangeBuilder, id: string, tag: string): TableNode {
  const row = builder.read(id);
  if (row?.tag !== tag) {
    throw new DiagnosticError([
      { code: "danglingReference", path: id, message: `Expected a ${tag} with id "${id}"` },
    ]);
  }
  return row;
}

/** Add a native drawing to an entity, as one change set. */
export function insertDrawing(
  builder: ChangeBuilder,
  { entityId, drawingId }: { entityId: string; drawingId: string },
  drawing: IRDocument,
): void {
  const entity = requireTag(builder, entityId, "entity");
  builder.insertNode(entityId, entity.children.length, {
    tag: "drawing",
    id: drawingId,
    props: {},
    children: drawingChildren(drawing),
  });
}

/**
 * Insert one operation at `index` in the drawing's operation order (the end
 * when `index` is past it). Concurrent inserts of different operations merge.
 */
export function insertDrawingOp(
  builder: ChangeBuilder,
  { drawingId, index }: { drawingId: string; index: number },
  op: Op,
): void {
  const drawing = requireTag(builder, drawingId, "drawing");
  const opRows = drawing.children.filter((id) => builder.read(id)?.tag === "op");
  const before = opRows[index];
  const at = before === undefined ? drawing.children.length : drawing.children.indexOf(before);
  builder.insertNode(drawingId, at, opNode(op));
}

/** Add a group to a drawing, after its other groups. */
export function insertDrawingGroup(builder: ChangeBuilder, drawingId: string, group: Group): void {
  const drawing = requireTag(builder, drawingId, "drawing");
  const groups = drawing.children.filter((id) => builder.read(id)?.tag === "group").length;
  builder.insertNode(drawingId, groups, groupNode(group));
}

function setChanged(builder: ChangeBuilder, row: TableNode, next: JsonObject): void {
  for (const key of new Set([...Object.keys(row.props), ...Object.keys(next)])) {
    const value = next[key];
    if (JSON.stringify(row.props[key]) !== JSON.stringify(value)) {
      builder.set(row.id, key, value);
    }
  }
}

/**
 * Update an operation field by field. Only changed fields are written, so
 * concurrent edits of different fields (a move and a recolor) both survive.
 */
export function setDrawingOp(builder: ChangeBuilder, op: Op): void {
  const { props } = opNode(op);
  setChanged(builder, requireTag(builder, op.id, "op"), props);
}

/** Update a group's parent or metadata, field by field. */
export function setDrawingGroup(builder: ChangeBuilder, group: Group): void {
  const { props } = groupNode(group);
  setChanged(builder, requireTag(builder, group.id, "group"), props);
}

/** Remove one operation or group from its drawing. */
export function removeDrawingNode(builder: ChangeBuilder, id: string): void {
  const tag = builder.read(id)?.tag;
  requireTag(builder, id, tag === "group" ? "group" : "op");
  builder.deleteNode(id);
}
