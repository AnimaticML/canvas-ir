import { parseDocument, transformOp } from "canvas-ir";
import type { IRDocument } from "canvas-ir";
import type { WorldEntity } from "@canvas-ir/world-document";
import { WRAPPED_SAMPLE, validateTextFlow } from "../text-flow";
import { morphWidget } from "./board-widgets";
import type { MorphWidget } from "./board-widgets";
import { validateSample } from "./sample-instance";
import type { SampleInstance } from "./sample-instance";
import { drawingRoot } from "./drawing-root";
import { workPlacement } from "./work-placement";
import { PLAYGROUND_BOARD_ID, componentId, placementKinds, writeMorphBlend } from "./board-state";
import type { Layout, PlacementKind, WorldNode } from "./board-state";

function layoutName(entity: WorldEntity): string {
  const name = entity.parameters?.name;
  if (typeof name !== "string" || entity.id !== componentId(entity.kind, name)) {
    throw new Error(`Invalid Playground placement ${entity.id}`);
  }
  if (["drawings", "inventory"].includes(entity.kind) && name !== PLAYGROUND_BOARD_ID) {
    throw new Error(`Invalid Playground marker ${entity.id}`);
  }
  return name;
}

function isPlacement(kind: string): kind is PlacementKind {
  return placementKinds.some((placement) => placement === kind);
}

/** A native drawing, or the packed string a version 1 board file held. */
function restoreDrawing(entity: WorldEntity, name: string, native?: IRDocument): IRDocument {
  const packed = entity.parameters?.document;
  const drawing =
    native ?? (typeof packed === "string" ? parseDocument(JSON.parse(packed)) : undefined);
  if (!drawing) {
    throw new Error(`Missing drawing data for ${name}`);
  }
  if (drawingRoot(drawing).id !== name) {
    throw new Error(`Drawing ID does not match ${name}`);
  }
  return drawing;
}

function allowedParameters({ id, kind }: WorldEntity): string[] {
  if (kind === "work") {
    return ["name", "target"];
  }
  if (id === "icons:morph" || kind === "widget") {
    return ["name", "component", "blend"];
  }
  if (id === componentId("content", WRAPPED_SAMPLE)) {
    return ["name", "component", "margin", "fontSize"];
  }
  if (kind === "sample") {
    return ["name", "component", "text", "visits"];
  }
  if (isPlacement(kind)) {
    return ["name", "component"];
  }
  if (kind === "drawing") {
    return ["name", "document"];
  }
  return ["name"];
}

const BOARD_KINDS: readonly string[] = [
  ...placementKinds,
  "sample",
  "widget",
  "work",
  "drawing",
  // Version 1 board files kept these flags and lists as marker entities.
  "removed",
  "drawings",
  "inventory",
];

function childReason(entity: WorldEntity, node: WorldNode): string | undefined {
  const children = node.content ?? [];
  const nativeDrawing = entity.kind === "drawing" && entity.drawingId !== undefined;
  return children.length > (nativeDrawing ? 1 : 0) ? "it has child elements" : undefined;
}

/**
 * Why a top-level entity is outside the board profile, or undefined when the
 * board reads it. Content outside the profile is kept and written back.
 */
export function outsideProfile(entity: WorldEntity, node: WorldNode): string | undefined {
  if (!BOARD_KINDS.includes(entity.kind)) {
    return `kind "${entity.kind}" is not a board component`;
  }
  if ([entity.relativeTo, entity.resourceId].some(Boolean)) {
    return "it uses a placement or resource reference";
  }
  const allowed = allowedParameters(entity);
  const extra = Object.keys(entity.parameters ?? {}).filter((key) => !allowed.includes(key));
  if (extra.length) {
    return `the board does not read its ${extra.join(", ")}`;
  }
  return childReason(entity, node);
}

function validateEntry(entity: WorldEntity, name: string): void {
  const parameters = entity.parameters ?? {};
  const component = entity.kind === "widget" ? "morph" : name;
  if (
    entity.kind !== "sample" &&
    parameters.component !== undefined &&
    parameters.component !== component
  ) {
    throw new Error(`Unsupported component reference on ${entity.id}`);
  }
}

function readWidget(entity: WorldEntity): MorphWidget {
  if (entity.parameters?.component !== "morph") {
    throw new Error(`Missing Morph component reference on ${entity.id}`);
  }
  return morphWidget(entity.id, entity.position, entity.parameters.blend);
}

function readSample(entity: WorldEntity): SampleInstance {
  const component = entity.parameters?.component;
  if (typeof component !== "string") {
    throw new Error(`Missing sample component reference on ${entity.id}`);
  }
  return validateSample({
    id: entity.id,
    position: entity.position,
    component,
    text: entity.parameters?.text,
    visits: entity.parameters?.visits,
  });
}

function restorePlacement(layout: Layout, kind: PlacementKind, entity: WorldEntity): void {
  const {
    position: { x, y },
    parameters,
  } = entity;
  Object.defineProperty(layout[kind], layoutName(entity), {
    value: { x, y },
    enumerable: true,
    writable: true,
    configurable: true,
  });
  const { blend, margin, fontSize } = parameters ?? {};
  if (blend !== undefined) {
    writeMorphBlend(layout, blend);
  }
  if (margin !== undefined || fontSize !== undefined) {
    layout.textFlow = validateTextFlow({ margin, fontSize });
  }
}

/** Read one entity of the board profile into the layout. Throws when its data is invalid. */
export function restoreEntry(layout: Layout, entity: WorldEntity, drawing?: IRDocument): void {
  const {
    kind,
    position: { x, y },
  } = entity;
  const name = layoutName(entity);
  validateEntry(entity, name);
  if (restoreComponent(layout, entity, drawing)) {
    return;
  }
  if (isPlacement(kind)) {
    restorePlacement(layout, kind, entity);
    return;
  }
  if (x !== 0 || y !== 0) {
    throw new Error(`Unsupported position on Playground entry ${entity.id}`);
  }
  restoreRecord(layout, entity, name);
}

/**
 * The board keeps a drawing's coordinates in its operations. When another
 * editor moved the drawing entity, the offset is applied to them on reading.
 */
function placeDrawing(drawing: IRDocument, { x, y }: { x: number; y: number }): IRDocument {
  if (x === 0 && y === 0) {
    return drawing;
  }
  const offset = { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
  return { ...drawing, ops: drawing.ops.map((op) => transformOp(op, offset)) };
}

function restoreComponent(layout: Layout, entity: WorldEntity, drawing?: IRDocument): boolean {
  const { id, kind, position, parameters } = entity;
  switch (kind) {
    case "drawing":
      (layout.drawings ??= []).push(
        placeDrawing(restoreDrawing(entity, layoutName(entity), drawing), position),
      );
      return true;
    case "sample":
      layout.samples[id] = readSample(entity);
      return true;
    case "widget":
      layout.widgets[id] = readWidget(entity);
      return true;
    case "work":
      layout.works[id] = workPlacement(id, position, parameters?.target);
      return true;
    default:
      return false;
  }
}

function restoreRecord(layout: Layout, entity: WorldEntity, name: string): void {
  switch (entity.kind) {
    case "removed":
      layout.removed.push(name);
      return;
    case "drawings":
      layout.drawings ??= [];
      return;
    case "inventory":
      layout.inventory = true;
      return;
    default:
      throw new Error(`Unknown Playground component ${entity.id}`);
  }
}
