import { parseDocument, serializeDocument } from "canvas-ir";
import type { IRDocument, Point } from "canvas-ir";
import {
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToSource,
} from "@canvas-ir/world-document";
import type { WorldEntity } from "@canvas-ir/world-document";
import { WRAPPED_SAMPLE, validateTextFlow } from "../text-flow";
import type { TextFlow } from "../text-flow";
import { morphWidget } from "./board-widgets";
import type { MorphWidget } from "./board-widgets";
import { validateSample, withSampleText } from "./sample-instance";
import type { SampleInstance } from "./sample-instance";
import { drawingRoot, validateDrawingIds } from "./drawing-root";

export { listSampleComponents } from "./sample-instance";

import {
  componentId,
  emptyLayout,
  placementKinds,
  placementParameters,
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
} from "./board-state";

export type { Layout } from "./board-state";

const boardId = "playground-board";

type EntryParameters = {
  name: string;
  document?: string;
  component?: string;
  text?: string;
  blend?: number;
} & Partial<TextFlow>;

function entry(kind: string, position: Point, parameters: EntryParameters) {
  return {
    tag: "entity",
    id: componentId(kind, parameters.name),
    props: { kind, position, parameters },
    content: [],
  };
}

function drawingId(drawing: IRDocument): string {
  const root = drawing.groups?.find(({ parent }) => parent === undefined);
  if (!root) {
    throw new Error("Every Playground drawing needs a root group");
  }
  return root.id;
}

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

export function writeSampleText(layout: Layout, id: string, text?: string): void {
  const current = Object.hasOwn(layout.samples, id) ? layout.samples[id] : undefined;
  if (!current) {
    throw new Error(`The board has no sample with ID ${id}`);
  }
  layout.samples[id] = withSampleText(current, text);
}

function componentEntries(layout: Layout) {
  const placements = placementKinds.flatMap((kind) =>
    Object.entries(layout[kind]).map(([name, position]) =>
      entry(kind, position, placementParameters(layout, kind, name)),
    ),
  );
  const widgets = Object.values(layout.widgets).map(({ id, component, position, blend }) =>
    entry("widget", position, { name: id.slice("widget:".length), component, blend }),
  );
  const samples = Object.values(layout.samples).map(({ id, component, position, text }) =>
    entry("sample", position, {
      name: id.slice("sample:".length),
      component,
      ...(text === undefined ? {} : { text }),
    }),
  );
  return [...placements, ...widgets, ...samples];
}

export function saveBoardLayout(layout: Layout): string {
  const origin = { x: 0, y: 0 };
  const removed = layout.removed.map((name) => entry("removed", origin, { name }));
  const drawings = layout.drawings?.map((drawing) =>
    entry("drawing", origin, { name: drawingId(drawing), document: serializeDocument(drawing) }),
  );
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: boardId,
      props: { version: "1", space: "2d" },
      content: [
        ...(layout.inventory ? [entry("inventory", origin, { name: boardId })] : []),
        ...componentEntries(layout),
        ...removed,
        ...(drawings ? [entry("drawings", origin, { name: boardId }), ...drawings] : []),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function layoutName(entity: WorldEntity): string {
  const name = entity.parameters?.name;
  if (typeof name !== "string" || entity.id !== componentId(entity.kind, name)) {
    throw new Error(`Invalid Playground placement ${entity.id}`);
  }
  if (["drawings", "inventory"].includes(entity.kind) && name !== boardId) {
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
  if (id === "icons:morph" || kind === "widget") {
    return ["name", "component", "blend"];
  }
  if (id === componentId("content", WRAPPED_SAMPLE)) {
    return ["name", "component", "margin", "fontSize"];
  }
  if (kind === "sample") {
    return ["name", "component", "text"];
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
  if (kind === "sample") {
    layout.samples[entity.id] = readSample(entity);
    return;
  }
  if (kind === "widget") {
    layout.widgets[entity.id] = readWidget(entity);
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
  if (!world.ok || world.value.space !== "2d" || world.value.id !== boardId) {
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
  validateDrawingIds(layout.drawings ?? [], Object.keys(layout.samples));
  return layout;
}
