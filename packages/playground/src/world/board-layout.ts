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
import { morphBlend, morphWidget } from "./board-widgets";
import type { MorphWidget } from "./board-widgets";

export interface Layout {
  version: 1;
  inventory: boolean;
  morphBlend?: number;
  widgets: Record<string, MorphWidget>;
  content: Record<string, Point>;
  windows: Record<string, Point>;
  icons: Record<string, Point>;
  removed: string[];
  drawings: IRDocument[] | null;
}

const boardId = "playground-board";

const placementKinds = ["content", "windows", "icons"] as const;

type PlacementKind = (typeof placementKinds)[number];

export function emptyLayout(): Layout {
  return {
    version: 1,
    inventory: false,
    widgets: {},
    content: {},
    windows: {},
    icons: {},
    removed: [],
    drawings: null,
  };
}

export function readLegacyLayout(raw: string | null): Layout {
  const value = JSON.parse(raw ?? "null") as Partial<Layout> | null;
  return value?.version === 1 ? { ...emptyLayout(), ...value } : emptyLayout();
}

type PlacementDefaults = Readonly<Record<PlacementKind, Readonly<Record<string, Point>>>>;

function authoredPositions(
  defaults: Readonly<Record<string, Point>>,
  saved: Record<string, Point>,
) {
  return Object.fromEntries(
    Object.entries({ ...defaults, ...saved }).map(([name, { x, y }]) => [name, { x, y }]),
  );
}

/** Resolve old placement overrides once. Later opens use the authored inventory. */
export function materializeBoard(layout: Layout, baseline: PlacementDefaults): Layout {
  return layout.inventory
    ? layout
    : {
        ...layout,
        inventory: true,
        content: authoredPositions(baseline.content, layout.content),
        icons: authoredPositions(baseline.icons, layout.icons),
        windows: authoredPositions(baseline.windows, layout.windows),
      };
}

function componentId(kind: string, name: string): string {
  return `${kind}:${encodeURIComponent(name)}`;
}

export function readBoardComponent(layout: Layout, id: string) {
  if (Object.hasOwn(layout.widgets, id)) {
    const widget = layout.widgets[id];
    if (widget) {
      return { ...widget, kind: "widget", position: { ...widget.position } };
    }
  }
  for (const kind of placementKinds) {
    const found = Object.entries(layout[kind]).find(([name]) => componentId(kind, name) === id);
    if (!found) {
      continue;
    }
    const [component, position] = found;
    if (kind === "content" && layout.removed.includes(component)) {
      return undefined;
    }
    const { blend } = placementParameters(layout, kind, component);
    return {
      id,
      kind,
      component,
      position: { ...position },
      ...(blend === undefined ? {} : { blend }),
    };
  }
}

export function writeMorphBlend(layout: Layout, blend: unknown, id = "icons:morph"): void {
  const value = morphBlend(blend);
  const widget = layout.widgets[id];
  if (widget) {
    layout.widgets[id] = { ...widget, blend: value };
    return;
  }
  if (id !== "icons:morph" || !Object.hasOwn(layout.icons, "morph")) {
    throw new Error(`The board has no Morph widget with ID ${id}`);
  }
  layout.morphBlend = value;
}

function placementParameters(layout: Layout, kind: PlacementKind, name: string) {
  const blend = kind === "icons" && name === "morph" ? layout.morphBlend : undefined;
  return { name, component: name, ...(blend === undefined ? {} : { blend }) };
}

function entry(
  kind: string,
  position: Point,
  parameters: { name: string; document?: string; component?: string; blend?: number },
) {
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

export function saveBoardLayout(layout: Layout): string {
  const origin = { x: 0, y: 0 };
  const placements = placementKinds.flatMap((kind) =>
    Object.entries(layout[kind]).map(([name, position]) =>
      entry(kind, position, placementParameters(layout, kind, name)),
    ),
  );
  const widgets = Object.values(layout.widgets).map(({ id, component, position, blend }) =>
    entry("widget", position, { name: id.slice("widget:".length), component, blend }),
  );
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
        ...placements,
        ...widgets,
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
  if (drawingId(drawing) !== name) {
    throw new Error(`Drawing ID does not match ${name}`);
  }
  return drawing;
}

function allowedParameters({ id, kind }: WorldEntity): string[] {
  if (id === "icons:morph" || kind === "widget") {
    return ["name", "component", "blend"];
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
  if (parameters.component !== undefined && parameters.component !== component) {
    throw new Error(`Unsupported component reference on ${entity.id}`);
  }
}

function readWidget(entity: WorldEntity): MorphWidget {
  if (entity.parameters?.component !== "morph") {
    throw new Error(`Missing Morph component reference on ${entity.id}`);
  }
  return morphWidget(entity.id, entity.position, entity.parameters.blend);
}

function restoreEntry(layout: Layout, entity: WorldEntity): void {
  const {
    kind,
    position: { x, y },
  } = entity;
  const name = layoutName(entity);
  validateEntry(entity, name);
  if (kind === "widget") {
    layout.widgets[entity.id] = readWidget(entity);
    return;
  }
  if (isPlacement(kind)) {
    Object.defineProperty(layout[kind], name, {
      value: { x, y },
      enumerable: true,
      writable: true,
      configurable: true,
    });
    const blend = entity.parameters?.blend;
    if (blend !== undefined) {
      writeMorphBlend(layout, blend);
    }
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
  return layout;
}
