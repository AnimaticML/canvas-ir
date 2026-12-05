import { parseDocument } from "canvas-ir";
import type { IRDocument } from "canvas-ir";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import type { WorldEntity } from "@canvas-ir/world-document";
import { WRAPPED_SAMPLE, validateTextFlow } from "../text-flow";
import { morphWidget } from "./board-widgets";
import type { MorphWidget } from "./board-widgets";
import { validateSample } from "./sample-instance";
import type { SampleInstance } from "./sample-instance";
import {
  drawingId,
  drawingRoot,
  validateDrawingIds,
  validateWidgetDrawingIds,
} from "./drawing-root";
import { workPlacement } from "./work-placement";

export { listSampleComponents } from "./sample-instance";

export { saveBoardLayout } from "./board-source";

import {
  PLAYGROUND_BOARD_ID,
  componentId,
  emptyLayout,
  placementKinds,
  writeMorphBlend,
} from "./board-state";
import type { Layout, PlacementKind } from "./board-state";

export {
  emptyLayout,
  materializeBoard,
  readBoardComponent,
  readLegacyLayout,
  writeMorphBlend,
  writeTextFlow,
  writeSampleText,
  writeChartVisits,
  writeChartVisit,
  writeChartVisitEdits,
  listBoardSamples,
  removeBoardSample,
  writeSamplePosition,
} from "./board-state";

export type { Layout } from "./board-state";

/** Add a component reference to the authored board without mounting it. */
export function addBoardSample(layout: Layout, input: SampleInstance): string {
  const instance = validateSample(input);
  const { id } = instance;
  if (Object.hasOwn(layout.samples, id)) {
    throw new Error(`The board already has a sample with ID ${id}`);
  }
  if (layout.drawings?.some((drawing) => drawingId(drawing) === id)) {
    throw new Error(`Drawing and sample share ID ${id}`);
  }
  layout.samples[id] = instance;
  return id;
}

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

function restoreDrawing(entity: WorldEntity, name: string): IRDocument {
  const value = entity.parameters?.document;
  if (typeof value !== "string") {
    throw new Error(`Missing drawing data for ${name}`);
  }
  const drawing = parseDocument(JSON.parse(value));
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

function validateEntry(entity: WorldEntity, name: string): void {
  if ([entity.parentId, entity.relativeTo, entity.resourceId].some(Boolean)) {
    throw new Error(`Unsupported references on Playground entry ${entity.id}`);
  }
  const parameters = entity.parameters ?? {};
  const allowed = allowedParameters(entity);
  if (Object.keys(parameters).some((key) => !allowed.includes(key))) {
    throw new Error(`Unsupported parameters on Playground entry ${entity.id}`);
  }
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

function restoreEntry(layout: Layout, entity: WorldEntity): void {
  const {
    kind,
    position: { x, y },
  } = entity;
  const name = layoutName(entity);
  validateEntry(entity, name);
  if (restoreComponent(layout, entity)) {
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

function restoreComponent(layout: Layout, entity: WorldEntity): boolean {
  const { id, kind, position, parameters } = entity;
  switch (kind) {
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
    case "drawing":
      (layout.drawings ??= []).push(restoreDrawing(entity, name));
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

function openBoardEntities(source: string) {
  const table = openWorldSource(source);
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  const world = projectWorld(table.value);
  if (!world.ok || world.value.space !== "2d" || world.value.id !== PLAYGROUND_BOARD_ID) {
    throw new Error("Expected a 2D Playground board");
  }
  const { resources, cameras, views, entities } = world.value;
  if (resources.size || cameras.size || views.size) {
    throw new Error("This Playground board cannot open resource, camera, or view declarations");
  }
  return entities;
}

export function openBoardLayout(source: string): Layout {
  const layout = emptyLayout();
  for (const entity of openBoardEntities(source).values()) {
    restoreEntry(layout, entity);
  }
  validateDrawingIds(layout.drawings ?? [], [
    ...Object.keys(layout.samples),
    ...Object.keys(layout.works),
  ]);
  validateWidgetDrawingIds(layout.drawings ?? [], Object.keys(layout.widgets));
  return layout;
}
