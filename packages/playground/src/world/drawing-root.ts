import type { Group, IRDocument } from "canvas-ir";

/** The root required when inserting a drawing as one group on the board. */
export function drawingRoot(drawing: IRDocument): Group {
  const roots = drawing.groups?.filter(({ parent }) => parent === undefined) ?? [];
  const [root] = roots;
  if (roots.length !== 1 || !root?.id || drawing.ops.some(({ group }) => group === undefined)) {
    throw new Error("A Playground drawing needs one named root group and grouped operations");
  }
  return root;
}
