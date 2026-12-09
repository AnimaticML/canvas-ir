import type { Diagnostic, JsonObject, Table, TableNode } from "ml-collab-codec";
import { ROOT_ID } from "ml-collab-codec";
import type { IRDocument } from "canvas-ir";

export interface WorldPosition {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

/**
 * How an entity is turned in its parent's frame. In 2D an `angle` in radians,
 * turning +x toward +y (clockwise on screen when y is down). In 3D a unit
 * quaternion; one that is not unit length is normalized.
 */
export type WorldRotation =
  | { readonly angle: number }
  | { readonly x: number; readonly y: number; readonly z: number; readonly w: number };

export interface Placement {
  readonly id: string;
  readonly parentId?: string;
  readonly relativeTo?: string;
  readonly position: WorldPosition;
  readonly worldPosition: WorldPosition;
  /** How it is turned in its parent's frame (schema version 3), when authored. */
  readonly rotation?: WorldRotation;
  /** How it is turned in the world: its own rotation composed with its parents'. */
  readonly worldRotation?: WorldRotation;
}

export interface WorldEntity extends Placement {
  readonly kind: string;
  readonly resourceId?: string;
  readonly parameters?: JsonObject;
  /** The ID of the `component` pin the entity is an instance of, when it has one. */
  readonly componentId?: string;
  /** The ID of the `document` reference the entity shows, when it has one. */
  readonly documentId?: string;
  /** The participant whose private region this entity's subtree is, when it has one. */
  readonly owner?: string;
  /** The ID of the entity's native drawing, when it has one. */
  readonly drawingId?: string;
}

/**
 * A dependency pin: the component's name, the declaration version its
 * authored data follows, and optionally the implementation version that
 * wrote it. It carries no code; the host gives the pin meaning.
 */
export interface WorldComponent {
  readonly id: string;
  readonly name: string;
  readonly declaration: string;
  readonly implementation?: string;
}

/** An external resource: where it is, its media type, and the content it was authored against. */
export interface WorldResource {
  readonly id: string;
  readonly uri: string;
  readonly type?: string;
  /** `sha256-` and the base64 SHA-256 of the content. */
  readonly digest?: string;
  readonly revision?: string;
}

/**
 * A reference to another document: its format and the document's ID, and
 * optionally the revision it was authored against. Without a revision it
 * follows the latest. Only the reference is stored here; the other document
 * keeps its own authority, history and permissions.
 */
export interface WorldDocumentRef {
  readonly id: string;
  readonly format: string;
  readonly formatVersion?: string;
  readonly target: string;
  readonly revision?: number;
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
  /** The revision each pinned resource was authored against, by resource ID. */
  readonly resourceRevisions: ReadonlyMap<string, string>;
  /** Each resource with its media type and digest, by resource ID. */
  readonly resourceEntries: ReadonlyMap<string, WorldResource>;
  readonly documents: ReadonlyMap<string, WorldDocumentRef>;
  readonly components: ReadonlyMap<string, WorldComponent>;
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
  document: ["world"],
  view: ["world"],
  component: ["world"],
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
