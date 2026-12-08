import type { Diagnostic, JsonObject, Table, TableNode } from "ml-collab-codec";
import { ROOT_ID } from "ml-collab-codec";
import type { IRDocument } from "canvas-ir";

export interface WorldPosition {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

export interface Placement {
  readonly id: string;
  readonly parentId?: string;
  readonly relativeTo?: string;
  readonly position: WorldPosition;
  readonly worldPosition: WorldPosition;
}

export interface WorldEntity extends Placement {
  readonly kind: string;
  readonly resourceId?: string;
  readonly parameters?: JsonObject;
  /** The ID of the entity's native drawing, when it has one. */
  readonly drawingId?: string;
}

export interface WorldDrawing {
  readonly id: string;
  readonly entityId: string;
  readonly document: IRDocument;
}

/** An element this core schema does not declare, kept as it is. */
export interface WorldOpaque {
  readonly id: string;
  readonly tag: string;
  readonly parentId?: string;
}

export interface WorldCamera extends Placement {
  readonly targetId: string;
}

export interface WorldView {
  readonly id: string;
  readonly cameraId: string;
  readonly cameraOverrideId?: string;
}

export interface WorldSnapshot {
  readonly id: string;
  readonly space: "2d" | "3d";
  /** The dialect the file targets, such as `canvas-ir.board@1`. */
  readonly profile?: string;
  readonly units?: "m" | "px";
  readonly y?: "up" | "down";
  readonly parameters?: JsonObject;
  readonly defaultCameraId?: string;
  readonly entities: ReadonlyMap<string, WorldEntity>;
  readonly resources: ReadonlyMap<string, string>;
  readonly cameras: ReadonlyMap<string, WorldCamera>;
  readonly views: ReadonlyMap<string, WorldView>;
  readonly drawings: ReadonlyMap<string, WorldDrawing>;
  /** Top-level elements with undeclared tags, in no particular order. */
  readonly opaque: ReadonlyMap<string, WorldOpaque>;
}

export const PARENTS: Readonly<Record<string, readonly string[]>> = {
  entity: ["world", "entity"],
  camera: ["world", "entity"],
  resource: ["world"],
  view: ["world"],
  drawing: ["entity"],
  group: ["drawing"],
  op: ["drawing"],
};

export function isDeclared(tag: string): boolean {
  return tag === "world" || Object.hasOwn(PARENTS, tag);
}

export function required<T>(value: T | undefined, detail: string): T {
  if (value === undefined) {
    throw new Error(detail);
  }
  return value;
}

export function reference(row: TableNode, property: string): string | undefined {
  const value = row.props[property];
  return typeof value === "string" ? value : undefined;
}

export function requiredReference(row: TableNode, property: string): string {
  return required(reference(row, property), `Missing ${property} on ${row.id}`);
}

export function container(row: TableNode): string | undefined {
  return row.parentId === ROOT_ID ? undefined : (row.parentId ?? undefined);
}

export function positionOf(row: TableNode): WorldPosition {
  const raw = row.props.position as unknown as WorldPosition;
  return { x: raw.x, y: raw.y, ...(typeof raw.z === "number" ? { z: raw.z } : {}) };
}

export type Issue = Pick<Diagnostic, "code" | "message">;

export function diagnostic(row: TableNode, property: string, issue: Issue): Diagnostic {
  const id = row.rootId ?? row.id;
  return { ...issue, path: `${id}.${property}`, nodeId: id };
}

export function drawingsOf(table: Table, row: TableNode): string[] {
  return row.children.filter((id) => table.get(id)?.tag === "drawing");
}

export function isPlaced(row: TableNode): boolean {
  return row.tag === "entity" || row.tag === "camera";
}
