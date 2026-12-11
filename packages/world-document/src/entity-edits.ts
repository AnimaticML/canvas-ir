// Edits that shape a World's entities: add one, remove one, turn it, change
// its component parameters. Each is one change set on a Codec builder; the
// caller validates the candidate (projectWorld) before submitting it.
import { DiagnosticError, ROOT_ID } from "ml-collab-codec";
import type { ChangeBuilder, JsonObject, TableNode } from "ml-collab-codec";
import type { WorldPosition, WorldRotation } from "./model";

/** An entity to add: its authored properties, as they are saved. */
export interface NewEntity {
  readonly id: string;
  readonly kind: string;
  readonly position: WorldPosition;
  readonly component?: string;
  readonly parameters?: JsonObject;
  readonly rotation?: WorldRotation;
  readonly resource?: string;
  readonly document?: string;
}

function requireEntity(builder: ChangeBuilder, id: string): TableNode {
  const row = builder.read(id);
  if (row?.tag !== "entity") {
    throw new DiagnosticError([
      { code: "danglingReference", path: id, message: `Expected an entity with id "${id}"` },
    ]);
  }
  return row;
}

function propsOf(entity: NewEntity): JsonObject {
  const props: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entity)) {
    if (key !== "id" && value !== undefined) {
      props[key] = value;
    }
  }
  return props as JsonObject;
}

/** Adds an entity at the end of the World, or of the entity `parent`. */
export function insertEntity(builder: ChangeBuilder, entity: NewEntity, parent?: string): void {
  if (builder.read(entity.id)) {
    throw new DiagnosticError([
      { code: "duplicateId", path: entity.id, message: `"${entity.id}" is already in the World` },
    ]);
  }
  const at = parent === undefined ? ROOT_ID : requireEntity(builder, parent).id;
  const children = builder.read(at)?.children.length ?? 0;
  builder.insertNode(at, children, { tag: "entity", id: entity.id, props: propsOf(entity) });
}

/** Removes an entity and everything placed in it. */
export function removeEntity(builder: ChangeBuilder, id: string): void {
  requireEntity(builder, id);
  builder.deleteNode(id);
}

/** Turns an entity in its parent's frame, or clears its rotation. */
export function turnEntity(
  builder: ChangeBuilder,
  id: string,
  rotation: WorldRotation | undefined,
): void {
  requireEntity(builder, id);
  builder.set(id, "rotation", rotation === undefined ? undefined : { ...rotation });
}

/** Replaces an entity's component parameters, writing only the ones that changed. */
export function setEntityParameters(
  builder: ChangeBuilder,
  id: string,
  parameters: JsonObject,
): void {
  const row = requireEntity(builder, id);
  const before = row.props.parameters as JsonObject | undefined;
  if (before === undefined) {
    builder.set(id, "parameters", parameters);
    return;
  }
  for (const key of new Set([...Object.keys(before), ...Object.keys(parameters)])) {
    if (JSON.stringify(before[key]) !== JSON.stringify(parameters[key])) {
      builder.set(id, ["parameters", key], parameters[key]);
    }
  }
}
