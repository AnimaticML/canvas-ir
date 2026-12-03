import type { IRDocument, Point } from "canvas-ir";
import { morphBlend } from "./board-widgets";
import type { MorphWidget } from "./board-widgets";
import type { SampleInstance } from "./sample-instance";

export interface Layout {
  version: 1;
  inventory: boolean;
  morphBlend?: number;
  widgets: Record<string, MorphWidget>;
  samples: Record<string, SampleInstance>;
  content: Record<string, Point>;
  windows: Record<string, Point>;
  icons: Record<string, Point>;
  removed: string[];
  drawings: IRDocument[] | null;
}

export const placementKinds = ["content", "windows", "icons"] as const;

export type PlacementKind = (typeof placementKinds)[number];

export function emptyLayout(): Layout {
  return {
    version: 1,
    inventory: false,
    widgets: {},
    samples: {},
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

export function componentId(kind: string, name: string): string {
  return `${kind}:${encodeURIComponent(name)}`;
}

interface BoardComponent {
  id: string;
  kind: PlacementKind | "widget" | "sample";
  component: string;
  position: Point;
  blend?: number;
}

function readPlacement(layout: Layout, id: string): BoardComponent | undefined {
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

export function readBoardComponent(layout: Layout, id: string): BoardComponent | undefined {
  const sample = Object.hasOwn(layout.samples, id) ? layout.samples[id] : undefined;
  if (sample) {
    return { ...sample, kind: "sample", position: { ...sample.position } };
  }
  const widget = Object.hasOwn(layout.widgets, id) ? layout.widgets[id] : undefined;
  if (widget) {
    return { ...widget, kind: "widget", position: { ...widget.position } };
  }
  return readPlacement(layout, id);
}

export function writeMorphBlend(layout: Layout, blend: unknown, id = "icons:morph"): void {
  const value = morphBlend(blend);
  const widget = Object.hasOwn(layout.widgets, id) ? layout.widgets[id] : undefined;
  if (widget) {
    layout.widgets[id] = { ...widget, blend: value };
    return;
  }
  if (id !== "icons:morph" || !Object.hasOwn(layout.icons, "morph")) {
    throw new Error(`The board has no Morph widget with ID ${id}`);
  }
  layout.morphBlend = value;
}

export function placementParameters(layout: Layout, kind: PlacementKind, name: string) {
  const blend = kind === "icons" && name === "morph" ? layout.morphBlend : undefined;
  return { name, component: name, ...(blend === undefined ? {} : { blend }) };
}
