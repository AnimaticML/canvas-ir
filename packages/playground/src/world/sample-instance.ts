import type { Point } from "canvas-ir";

export interface SampleInstance {
  readonly id: string;
  readonly component: string;
  readonly position: Point;
}

const svgComponents = new Set(["Badge", "Chart", "Star"]);

export function validateSample({ id, component, position }: SampleInstance): SampleInstance {
  if (!/^sample:[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) {
    throw new Error("A sample ID must start with sample: and contain letters, digits, _ or -");
  }
  if (!svgComponents.has(component)) {
    throw new Error(`Unsupported sample component ${component}`);
  }
  const { x, y } = position;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Sample position must contain finite coordinates");
  }
  return { id, component, position: { x, y } };
}
