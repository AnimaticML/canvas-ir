import type { IRDocument } from "canvas-ir";
import { MORPH_ID, dayToNight } from "./morph-demo";
import { widgetPreviewId } from "./world/board-widgets";

export function morphSceneId(id: string): string {
  return id === "icons:morph" ? MORPH_ID : widgetPreviewId(id);
}

export function morphInstance(id: string, blend: number): IRDocument {
  const base = dayToNight().at(blend);
  const root = morphSceneId(id);
  if (root === MORPH_ID) {
    return base;
  }
  const rename = (value: string): string => value.replace(/^morph-demo(?=\/|$)/, root);
  return {
    version: 1,
    groups: (base.groups ?? []).map((group) => ({
      ...group,
      id: rename(group.id),
      ...(group.parent === undefined ? {} : { parent: rename(group.parent) }),
    })),
    ops: base.ops.map((op) => ({
      ...op,
      ...(op.group === undefined ? {} : { group: rename(op.group) }),
    })),
  };
}
