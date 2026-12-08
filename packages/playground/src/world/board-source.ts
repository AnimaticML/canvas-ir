import { groupMemberId } from "canvas-ir";
import type { IRDocument, Point } from "canvas-ir";
import { drawingJson, openWorldJson, worldSchema, worldToSource } from "@canvas-ir/world-document";
import type { TextFlow } from "../text-flow";
import {
  BOARD_PROFILE,
  PLAYGROUND_BOARD_ID,
  componentId,
  placementKinds,
  placementParameters,
} from "./board-state";
import type { Layout } from "./board-state";
import { drawingId, validateDrawingIds } from "./drawing-root";

type EntryParameters = {
  name: string;
  component?: string;
  text?: string;
  target?: string;
  visits?: readonly number[];
  blend?: number;
} & Partial<TextFlow>;

function entry(kind: string, position: Point, parameters: EntryParameters) {
  return {
    tag: "entity",
    id: componentId(kind, parameters.name),
    props: { kind, position, parameters },
    content: [] as unknown[],
  };
}

/**
 * World element IDs are unique across the file, so each group and operation
 * is saved under its scene ID: its root's name, a slash, its own name.
 */
export function resolveDrawing(drawing: IRDocument): IRDocument {
  const root = drawingId(drawing);
  const resolve = (id: string) => groupMemberId(root, id);
  return {
    ...drawing,
    ...(drawing.groups
      ? {
          groups: drawing.groups.map((group) => ({
            ...group,
            id: resolve(group.id),
            ...(group.parent === undefined ? {} : { parent: resolve(group.parent) }),
          })),
        }
      : {}),
    ops: drawing.ops.map((op) => ({
      ...op,
      id: resolve(op.id),
      ...(op.group === undefined ? {} : { group: resolve(op.group) }),
    })),
  };
}

function drawingEntry(drawing: IRDocument) {
  const name = drawingId(drawing);
  const id = componentId("drawing", name);
  return {
    ...entry("drawing", { x: 0, y: 0 }, { name }),
    content: [drawingJson(`${id}/ir`, resolveDrawing(drawing))],
  };
}

function rootParameters(layout: Layout) {
  const parameters = {
    ...layout.preserved?.parameters,
    ...(layout.inventory ? { inventory: true } : {}),
    ...(layout.drawings ? { drawings: true } : {}),
    ...(layout.removed.length ? { removed: layout.removed } : {}),
  };
  return Object.keys(parameters).length ? { parameters } : {};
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
  const samples = Object.values(layout.samples).map(({ id, component, position, text, visits }) =>
    entry("sample", position, {
      name: id.slice("sample:".length),
      component,
      ...(text === undefined ? {} : { text }),
      ...(visits === undefined ? {} : { visits }),
    }),
  );
  const works = Object.values(layout.works).map(({ id, position, target }) =>
    entry("work", position, { name: id.slice("work:".length), target }),
  );
  return [...placements, ...widgets, ...samples, ...works];
}

export function saveBoardLayout(layout: Layout): string {
  const drawings = layout.drawings ?? [];
  validateDrawingIds(drawings, [...Object.keys(layout.samples), ...Object.keys(layout.works)]);
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: layout.preserved?.rootId ?? PLAYGROUND_BOARD_ID,
      props: {
        version: worldSchema.version,
        space: "2d",
        profile: BOARD_PROFILE,
        units: "px",
        y: "down",
        ...rootParameters(layout),
      },
      content: [
        ...componentEntries(layout),
        ...drawings.map(drawingEntry),
        ...(layout.preserved?.nodes ?? []),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}
