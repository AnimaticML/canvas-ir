import type { Point } from "canvas-ir";
import { editChartVisits, validateChartVisits } from "../chart-data";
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

function samplePosition({ x, y }: Point): Point {
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Sample position must contain finite coordinates");
  }
  return { x, y };
}

export function withSamplePosition(sample: SampleInstance, position: Point): SampleInstance {
  const { x, y } = samplePosition(position);
  return sample.position.x === x && sample.position.y === y
    ? sample
    : { ...sample, position: { x, y } };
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
  requireChart(sample);
  return validateSample({ ...sample, visits });
}

function requireChart(sample: SampleInstance): void {
  if (sample.component !== D3_SAMPLE) {
    throw new Error(`Sample component ${sample.component} does not accept visits`);
  }
}

export function withChartVisit(sample: SampleInstance, edit: ChartVisitEdit): SampleInstance {
  return withChartVisitEdits(sample, [edit]);
}

export function withChartVisitEdits(
  sample: SampleInstance,
  edits: readonly ChartVisitEdit[],
): SampleInstance {
  if (edits.length === 0) {
    requireChart(sample);
    return sample;
  }
  return withChartVisits(sample, editChartVisits(sample.visits, edits));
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
  const authored = validateSampleText(component, text);
  const data = readVisits(component, visits);
  return {
    id,
    component,
    position: samplePosition(position),
    ...(authored === undefined ? {} : { text: authored }),
    ...(data === undefined ? {} : { visits: data }),
  };
}
