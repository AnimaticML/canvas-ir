import { groupMemberId } from "canvas-ir";
import type { Group, IRDocument } from "canvas-ir";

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

export function validateDrawingIds(
  drawings: readonly IRDocument[],
  componentIds: readonly string[],
) {
  const seen = new Set<string>();
  const components = new Set(componentIds);
  for (const drawing of drawings) {
    registerDrawingIds(drawing, seen, components);
  }
}

function registerDrawingIds(drawing: IRDocument, seen: Set<string>, components: Set<string>) {
  const { id: root } = drawingRoot(drawing);
  for (const { id } of [...(drawing.groups ?? []), ...drawing.ops]) {
    const resolved = groupMemberId(root, id);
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
