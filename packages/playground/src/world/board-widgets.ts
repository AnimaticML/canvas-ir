import type { Point } from "canvas-ir";

export interface MorphWidget {
  readonly id: string;
  readonly component: "morph";
  readonly position: Point;
  readonly blend: number;
}

export function widgetPreviewId(id: string): string {
  return `${id}/preview`;
}

export function morphBlend(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1) {
    throw new Error("Morph blend must be between 0 and 1");
  }
  return value;
}

export function morphWidget(id: string, position: Point, blend: unknown): MorphWidget {
  if (!/^widget:[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) {
    throw new Error("A widget ID must start with widget: and contain letters, digits, _ or -");
  }
  const { x, y } = position;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Widget position must contain finite coordinates");
  }
  return { id, component: "morph", position: { x, y }, blend: morphBlend(blend) };
}
