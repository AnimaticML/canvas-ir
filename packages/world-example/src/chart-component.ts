import type { ComponentDeclaration, ComponentImplementation } from "@canvas-ir/world-document";
import type { JsonObject } from "ml-collab-codec";

const CHART = "canvas-ir.chart";

const point = {
  type: "object",
  properties: { label: { type: "string", minLength: 1 }, value: { type: "number" } },
  required: ["label", "value"],
  additionalProperties: false,
} as const;

/** A chart's authored data: its kind, an optional title and its data points. */
export const chartV1: ComponentDeclaration = {
  name: CHART,
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: {
    type: "object",
    properties: {
      kind: { type: "string", enum: ["bar", "line"] },
      title: { type: "string" },
      series: { type: "array", items: point, maxItems: 500 },
    },
    required: ["kind", "series"],
    additionalProperties: false,
  },
  actions: { addPoint: { role: "author", params: point, writes: ["series"] } },
  events: { picked: { payload: point } },
};

/** The code behind version 1.0's actions. */
export const chartCode: ComponentImplementation = {
  name: CHART,
  implementation: "1.0.0",
  actions: {
    addPoint: (builder, { entity, params }) => {
      const series = (entity.parameters?.series ?? []) as readonly JsonObject[];
      builder.set(entity.id, ["parameters", "series"], [...series, params]);
    },
  },
};
