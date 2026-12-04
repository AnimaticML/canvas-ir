import type { Point } from "canvas-ir";
import { editChartVisit, validateChartVisits } from "../chart-data";
import type { ChartVisitEdit } from "../chart-data";
import {
  CHART_JS_SAMPLE,
  CIRCLE_SAMPLE,
  D3_SAMPLE,
  EMBED_SAMPLE,
  SHAPES_SAMPLE,
  TEXT_BLOCK_SAMPLE,
} from "../sample";

export interface SampleInstance {
  readonly id: string;
  readonly component: string;
  readonly position: Point;
  readonly text?: string;
  readonly visits?: readonly number[];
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
  TEXT_BLOCK_SAMPLE,
] as const;

export function listSampleComponents() {
  return components.map((component) => ({ component, label: component }));
}

export const SAMPLE_TEXT_LIMIT = 240;

export function supportsSampleText(component: string): boolean {
  return component === CIRCLE_SAMPLE;
}

function validateSampleText(component: string, text: unknown): string | undefined {
  if (text === undefined) {
    return undefined;
  }
  if (!supportsSampleText(component)) {
    throw new Error(`Sample component ${component} does not accept text`);
  }
  if (typeof text !== "string" || !text.trim() || text.length > SAMPLE_TEXT_LIMIT) {
    throw new Error(`Sample text must contain 1 to ${String(SAMPLE_TEXT_LIMIT)} characters`);
  }
  return text;
}

export function withSampleText(sample: SampleInstance, text?: string): SampleInstance {
  if (!supportsSampleText(sample.component)) {
    throw new Error(`Sample component ${sample.component} does not accept text`);
  }
  return validateSample({ ...sample, text });
}

export function withChartVisits(
  sample: SampleInstance,
  visits?: readonly number[],
): SampleInstance {
  if (sample.component !== D3_SAMPLE) {
    throw new Error(`Sample component ${sample.component} does not accept visits`);
  }
  return validateSample({ ...sample, visits });
}

export function withChartVisit(sample: SampleInstance, edit: ChartVisitEdit): SampleInstance {
  return withChartVisits(sample, editChartVisit(sample.visits, edit));
}

function readVisits(component: string, visits: unknown): readonly number[] | undefined {
  if (visits === undefined) {
    return undefined;
  }
  if (component !== D3_SAMPLE) {
    throw new Error(`Sample component ${component} does not accept visits`);
  }
  return validateChartVisits(visits);
}

export function validateSample({
  id,
  component,
  position,
  text,
  visits,
}: Omit<SampleInstance, "text" | "visits"> & { text?: unknown; visits?: unknown }): SampleInstance {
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
  const authored = validateSampleText(component, text);
  const data = readVisits(component, visits);
  return {
    id,
    component,
    position: { x, y },
    ...(authored === undefined ? {} : { text: authored }),
    ...(data === undefined ? {} : { visits: data }),
  };
}
