import { groupMemberId } from "canvas-ir";
import type { Group, IRDocument } from "canvas-ir";
import { widgetPreviewId } from "./board-widgets";

export function drawingId(drawing: IRDocument): string {
  const root = drawing.groups?.find(({ parent }) => parent === undefined);
  if (!root) {
    throw new Error("Every Playground drawing needs a root group");
  }
  return root.id;
}

/** The root required when inserting a drawing as one group on the board. */
export function drawingRoot(drawing: IRDocument): Group {
  const roots = drawing.groups?.filter(({ parent }) => parent === undefined) ?? [];
  const [root] = roots;
  if (roots.length !== 1 || !root?.id || drawing.ops.some(({ group }) => group === undefined)) {
    throw new Error("A Playground drawing needs one named root group and grouped operations");
  }
  return root;
}

export function tagAuthoredDrawing(drawing: IRDocument, root: Group): IRDocument {
  return {
    ...drawing,
    groups: (drawing.groups ?? []).map((group) =>
      group === root ? { ...group, meta: { ...group.meta, source: "drawn" } } : group,
    ),
  };
}

export function validateWidgetDrawingIds(
  drawings: readonly IRDocument[],
  widgets: readonly string[],
) {
  if (widgets.length === 0) {
    return;
  }
  const roots = widgets.flatMap((id) => {
    const preview = widgetPreviewId(id);
    return [preview, `${preview}:window`];
  });
  for (const drawing of drawings) {
    const collision = resolvedDrawingIds(drawing).find((resolved) =>
      roots.some((root) => resolved === root || resolved.startsWith(`${root}/`)),
    );
    if (collision) {
      throw new Error(`Drawing and Morph widget share ID ${collision}`);
    }
  }
}

export function validateDrawingIds(
  drawings: readonly IRDocument[],
  componentIds: Iterable<string>,
) {
  const seen = new Set<string>();
  const components = new Set(componentIds);
  for (const drawing of drawings) {
    registerDrawingIds(drawing, seen, components);
  }
}

function resolvedDrawingIds(drawing: IRDocument): string[] {
  const { id: root } = drawingRoot(drawing);
  return [...(drawing.groups ?? []), ...drawing.ops].map(({ id }) => groupMemberId(root, id));
}

function registerDrawingIds(drawing: IRDocument, seen: Set<string>, components: Set<string>) {
  for (const resolved of resolvedDrawingIds(drawing)) {
    if (components.has(resolved)) {
      throw new Error(
        `Drawing and ${resolved.startsWith("work:") ? "work" : "sample"} share ID ${resolved}`,
      );
    }
    if (seen.has(resolved)) {
      throw new Error(`Playground drawings share scene ID ${resolved}`);
    }
    seen.add(resolved);
  }
}
