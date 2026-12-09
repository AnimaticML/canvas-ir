import { groupMemberId } from "canvas-ir";
import type { IRDocument, Point } from "canvas-ir";
import { drawingJson, openWorldJson, worldSchema, worldToSource } from "@canvas-ir/world-document";
import type { TextFlow } from "../text-flow";
import {
  BOARD_PROFILE,
  PLAYGROUND_BOARD_ID,
  componentId,
  placementKinds,
  placementSettings,
} from "./board-state";
import type { Layout } from "./board-state";
import { drawingId, validateDrawingIds } from "./drawing-root";
import { boardPin, pinId, sampleKind } from "./board-components";
import { connectorOf, toLink } from "./board-links";
import type { LinkParameters } from "./board-links";
import { placedKind } from "./board-typed";

type EntryParameters = {
  text?: string;
  target?: string;
  visits?: readonly number[];
  blend?: number;
  demo?: string;
} & Partial<TextFlow>;

/** An element saved under the component it is: `kind` and its pin name it, the ID places it. */
interface Entry {
  readonly id: string;
  readonly kind: string;
  readonly position: Point;
  readonly parameters?: EntryParameters | LinkParameters;
}

function entry({ id, kind, position, parameters = {} }: Entry) {
  return {
    tag: "entity",
    id,
    props: {
      kind,
      component: pinId(kind),
      position,
      ...(Object.keys(parameters).length ? { parameters } : {}),
    },
    content: [] as unknown[],
  };
}

function placed(category: string, name: string, rest: Omit<Entry, "id" | "kind">) {
  const kind = placedKind(category, name);
  if (kind === undefined) {
    throw new Error(`The board cannot save ${category} ${name}`);
  }
  return entry({ id: componentId(category, name), kind, ...rest });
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
  const connector = connectorOf(drawing);
  const link = connector ? toLink(drawing, connector) : undefined;
  const category = link ? "link" : "drawing";
  const id = componentId(category, name);
  return {
    ...entry({ id, kind: category, position: { x: 0, y: 0 }, parameters: link?.parameters ?? {} }),
    content: [drawingJson(`${id}/ir`, resolveDrawing(link?.drawing ?? drawing))],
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

function placementEntries(layout: Layout) {
  return placementKinds.flatMap((category) =>
    Object.entries(layout[category]).map(([name, position]) => {
      const demo = category === "content" ? {} : { demo: name };
      const settings = placementSettings(layout, category, name);
      return placed(category, name, { position, parameters: { ...demo, ...settings } });
    }),
  );
}

function componentEntries(layout: Layout) {
  const widgets = Object.values(layout.widgets).map(({ id, position, blend }) =>
    entry({ id, kind: "morph", position, parameters: { blend } }),
  );
  const samples = Object.values(layout.samples).map(({ id, component, position, text, visits }) =>
    entry({
      id,
      kind: sampleKind(component) ?? component,
      position,
      parameters: {
        ...(text === undefined ? {} : { text }),
        ...(visits === undefined ? {} : { visits }),
      },
    }),
  );
  const works = Object.values(layout.works).map(({ id, position, target }) =>
    entry({ id, kind: "work", position, parameters: { target } }),
  );
  return [...placementEntries(layout), ...widgets, ...samples, ...works];
}

/** One pin for each component the saved elements use, before them. */
function pins(entries: readonly { props: { kind: string } }[]) {
  const kinds = new Set(entries.map(({ props }) => props.kind));
  return [...kinds].sort().map(boardPin);
}

export function saveBoardLayout(layout: Layout): string {
  const drawings = layout.drawings ?? [];
  validateDrawingIds(drawings, [...Object.keys(layout.samples), ...Object.keys(layout.works)]);
  const entries = [...componentEntries(layout), ...drawings.map(drawingEntry)];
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
      content: [...pins(entries), ...entries, ...(layout.preserved?.nodes ?? [])],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}
