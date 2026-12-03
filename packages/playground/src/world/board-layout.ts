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

export interface Layout {
  version: 1;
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
  return { version: 1, content: {}, windows: {}, icons: {}, removed: [], drawings: null };
}

export function readLegacyLayout(raw: string | null): Layout {
  const value = JSON.parse(raw ?? "null") as Partial<Layout> | null;
  return value?.version === 1 ? { ...emptyLayout(), ...value } : emptyLayout();
}

function entry(kind: string, position: Point, parameters: { name: string; document?: string }) {
  return {
    tag: "entity",
    id: `${kind}:${encodeURIComponent(parameters.name)}`,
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
    Object.entries(layout[kind]).map(([name, position]) => entry(kind, position, { name })),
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
        ...placements,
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
  if (typeof name !== "string" || entity.id !== `${entity.kind}:${encodeURIComponent(name)}`) {
    throw new Error(`Invalid Playground placement ${entity.id}`);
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

function restoreEntry(layout: Layout, entity: WorldEntity): void {
  const { kind, worldPosition } = entity;
  const name = layoutName(entity);
  if (isPlacement(kind)) {
    const { x, y } = worldPosition;
    Object.defineProperty(layout[kind], name, {
      value: { x, y },
      enumerable: true,
      writable: true,
    });
  } else if (kind === "removed") {
    layout.removed.push(name);
  } else if (kind === "drawing") {
    (layout.drawings ??= []).push(restoreDrawing(entity, name));
  } else if (kind === "drawings" && name === boardId) {
    layout.drawings ??= [];
  } else {
    throw new Error(`Unknown Playground component ${kind}`);
  }
}

export function openBoardLayout(source: string): Layout {
  const table = openWorldSource(source);
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  const world = projectWorld(table.value);
  if (!world.ok || world.value.space !== "2d" || world.value.id !== boardId) {
    throw new Error("Expected a 2D Playground board");
  }
  const layout = emptyLayout();
  for (const entity of world.value.entities.values()) {
    restoreEntry(layout, entity);
  }
  return layout;
}
