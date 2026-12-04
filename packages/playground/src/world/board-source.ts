import { serializeDocument } from "canvas-ir";
import type { Point } from "canvas-ir";
import { openWorldJson, worldSchema, worldToSource } from "@canvas-ir/world-document";
import type { TextFlow } from "../text-flow";
import {
  PLAYGROUND_BOARD_ID,
  componentId,
  placementKinds,
  placementParameters,
} from "./board-state";
import type { Layout } from "./board-state";
import { drawingId } from "./drawing-root";

type EntryParameters = {
  name: string;
  document?: string;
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
    content: [],
  };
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
  const origin = { x: 0, y: 0 };
  const removed = layout.removed.map((name) => entry("removed", origin, { name }));
  const drawings = layout.drawings?.map((drawing) =>
    entry("drawing", origin, {
      name: drawingId(drawing),
      document: serializeDocument(drawing),
    }),
  );
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: PLAYGROUND_BOARD_ID,
      props: { version: "1", space: "2d" },
      content: [
        ...(layout.inventory ? [entry("inventory", origin, { name: PLAYGROUND_BOARD_ID })] : []),
        ...componentEntries(layout),
        ...removed,
        ...(drawings
          ? [entry("drawings", origin, { name: PLAYGROUND_BOARD_ID }), ...drawings]
          : []),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}
