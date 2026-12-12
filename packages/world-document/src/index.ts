import {
  applyChanges,
  createAllocator,
  decodeDocumentJson,
  DiagnosticError,
  fromTable,
  parseDocument,
  serializeDocument,
  toTable,
  validateDocument,
} from "ml-collab-codec";
import type { Change, ChangeBuilder, DocumentModel, Result, Table } from "ml-collab-codec";
import { projectValidatedTable } from "./projection";
import type { WorldPosition, WorldSnapshot } from "./projection";
import { worldSchema, worldSchemaV1, worldSchemaV2 } from "./schema";

export { worldSchema, worldSchemaV1, worldSchemaV2 };

export { worldSchemaDefinition } from "./schema";

export {
  checkComponentWrites,
  componentStatus,
  parameterProblems,
  pinComponent,
  readsVersion,
} from "./components";

export type {
  ActionDeclaration,
  ActionRole,
  ComponentDeclaration,
  ComponentStatus,
  EventDeclaration,
} from "./components";

export { ComponentCatalog, mayRun, runAction, undeclaredWrites } from "./actions";

export type { ActionCall, ActionHandler, ActionRequest, ComponentImplementation } from "./actions";

export {
  drawingJson,
  insertDrawing,
  insertDrawingGroup,
  insertDrawingOp,
  removeDrawingNode,
  setDrawingGroup,
  setDrawingOp,
} from "./drawing";

export type {
  WorldCamera,
  WorldComponent,
  WorldDocumentRef,
  WorldDrawing,
  WorldEntity,
  WorldOpaque,
  WorldPosition,
  WorldResource,
  WorldRotation,
  WorldSnapshot,
  WorldView,
} from "./projection";

function open(parsed: Result<DocumentModel>): Result<Table> {
  if (!parsed.ok) {
    return parsed;
  }
  const table = toTable(parsed.value, createAllocator());
  const projected = projectValidatedTable(table);
  return projected.ok ? { ok: true, value: table, diagnostics: [] } : projected;
}

/** Each version is a subset of the next, so upgrading only restamps the root. */
function upgrade(parsed: Result<DocumentModel>): Result<DocumentModel> {
  if (!parsed.ok) {
    return parsed;
  }
  const { root } = parsed.value;
  return {
    ...parsed,
    value: {
      schemaId: worldSchema.id,
      schemaVersion: worldSchema.version,
      root: { ...root, props: { ...root.props, version: worldSchema.version } },
    },
  };
}

const OLDER = [worldSchemaV1, worldSchemaV2];

function olderSource(source: string) {
  const version = /^\s*<world\b[^>]*\sversion="(\d+)"/.exec(source)?.[1];
  return OLDER.find((schema) => schema.version === version);
}

/** Open tagged source of any version; older versions are upgraded on read. */
export function openWorldSource(source: string): Result<Table> {
  const older = olderSource(source);
  return open(older ? upgrade(parseDocument(source, older)) : parseDocument(source, worldSchema));
}

function olderJson(json: unknown) {
  const version = (json as { schemaVersion?: unknown } | null)?.schemaVersion;
  return OLDER.find((schema) => schema.version === version);
}

/** Open a JSON model of any version; older versions are upgraded on read. */
export function openWorldJson(json: unknown): Result<Table> {
  const older = olderJson(json);
  return open(
    older ? upgrade(decodeDocumentJson(json, older)) : decodeDocumentJson(json, worldSchema),
  );
}

export function worldToJson(table: Table): DocumentModel {
  return fromTable(table, worldSchema.id, worldSchema.version);
}

export function worldToSource(table: Table): string {
  return serializeDocument(worldToJson(table), worldSchema);
}

export function projectWorld(table: Table): Result<WorldSnapshot> {
  try {
    const diagnostics = validateDocument(worldToJson(table).root, worldSchema);
    return diagnostics.length ? { ok: false, diagnostics } : projectValidatedTable(table);
  } catch (error) {
    if (error instanceof DiagnosticError) {
      return { ok: false, diagnostics: error.diagnostics };
    }
    throw error;
  }
}

/** Codec authority validator for world references and placement, used alongside the schema. */
export function validateWorldCandidate(candidate: Table): string | null {
  const result = projectWorld(candidate);
  return result.ok ? null : new DiagnosticError(result.diagnostics).message;
}

/** Applies a local transaction or its inverse and validates the entire candidate. */
export function applyWorldChanges(table: Table, changes: readonly Change[]): Table {
  const candidate = applyChanges(table, changes);
  const result = projectWorld(candidate);
  if (!result.ok) {
    throw new DiagnosticError(result.diagnostics);
  }
  return candidate;
}

/** Set a movable entity's position in its authored coordinate space. */
export function moveEntity(
  builder: ChangeBuilder,
  entityId: string,
  position: WorldPosition,
): void {
  requireTag(builder, entityId, "entity");
  setPosition(builder, entityId, position);
}

/** Set a virtual camera's position in its authored coordinate space. */
export function moveCamera(
  builder: ChangeBuilder,
  cameraId: string,
  position: WorldPosition,
): void {
  requireTag(builder, cameraId, "camera");
  setPosition(builder, cameraId, position);
}

function setPosition(builder: ChangeBuilder, id: string, position: WorldPosition): void {
  const { x, y, z } = position;
  builder.set(id, "position", { x, y, ...(z === undefined ? {} : { z }) });
}

/** Change one occurrence's camera, or clear its override to use the world default. */
export function setViewCamera(builder: ChangeBuilder, viewId: string, cameraId?: string): void {
  requireTag(builder, viewId, "view");
  if (cameraId !== undefined) {
    requireTag(builder, cameraId, "camera");
  }
  builder.set(viewId, "camera", cameraId);
}

function requireTag(builder: ChangeBuilder, id: string, tag: string): void {
  if (builder.read(id)?.tag !== tag) {
    throw new DiagnosticError([
      { code: "danglingReference", path: id, message: `Expected a ${tag} with id "${id}"` },
    ]);
  }
}

export { digestOf, ResourceLoader, resolveDocument } from "./resources";

export { insertEntity, removeEntity, setEntityParameters, turnEntity } from "./entity-edits";

export type { NewEntity } from "./entity-edits";

export type {
  DocumentReadiness,
  DocumentSource,
  OpenedDocument,
  ResourceFetch,
  ResourceReadiness,
} from "./resources";

export {
  insideSpace,
  mountsOf,
  moveItem,
  placedNodes,
  placeItem,
  PLACEMENT_KIND,
  releaseItem,
} from "./mounts";

export type {
  EditOutcome,
  ElementEdit,
  ElementFrame,
  ElementMode,
  ElementNode,
  ElementPackage,
  ItemFrame,
  ItemPlacement,
  MountContext,
  Mount,
  MountedElement,
} from "./mounts";
