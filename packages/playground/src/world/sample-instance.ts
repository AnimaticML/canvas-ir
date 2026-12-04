import type { Point } from "canvas-ir";
import { CHART_JS_SAMPLE, CIRCLE_SAMPLE, D3_SAMPLE, EMBED_SAMPLE, SHAPES_SAMPLE } from "../sample";

export interface SampleInstance {
  readonly id: string;
  readonly component: string;
  readonly position: Point;
}

const components = [
  "Badge",
  "Chart",
  "Star",
  D3_SAMPLE,
  CHART_JS_SAMPLE,
  EMBED_SAMPLE,
  CIRCLE_SAMPLE,
  SHAPES_SAMPLE,
] as const;

export function listSampleComponents() {
  return components.map((component) => ({ component, label: component }));
}

export function validateSample({ id, component, position }: SampleInstance): SampleInstance {
  if (!/^sample:[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) {
    throw new Error("A sample ID must start with sample: and contain letters, digits, _ or -");
  }
  if (!components.some((name) => name === component)) {
    throw new Error(`Unsupported sample component ${component}`);
  }
  const { x, y } = position;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Sample position must contain finite coordinates");
  }
  return { id, component, position: { x, y } };
}
