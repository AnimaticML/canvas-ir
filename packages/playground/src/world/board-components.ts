import type { ComponentDeclaration } from "@canvas-ir/world-document";
import {
  CHART_JS_SAMPLE,
  CIRCLE_SAMPLE,
  D3_SAMPLE,
  EMBED_SAMPLE,
  SHAPES_SAMPLE,
  TEXT_BLOCK_SAMPLE,
} from "../sample";
import { WRAPPED_SAMPLE } from "../text-flow";

/**
 * The board's components. A saved entity's `kind` names one of them, and its
 * `component` pins it; the category it fills on the board (built-in content,
 * a window, an icon, an added sample, a widget, a work, a drawing, a link)
 * is the prefix of its ID.
 */
const SAMPLE_KINDS = {
  Badge: "badge",
  Chart: "chart",
  Star: "star",
  Controls: "controls",
  [D3_SAMPLE]: "d3-chart",
  [CHART_JS_SAMPLE]: "chartjs-chart",
  [EMBED_SAMPLE]: "embed",
  [CIRCLE_SAMPLE]: "text-circle",
  [SHAPES_SAMPLE]: "canvas-shapes",
  [TEXT_BLOCK_SAMPLE]: "text-block",
  [WRAPPED_SAMPLE]: "text-around-shapes",
} as const satisfies Record<string, string>;

type SampleName = keyof typeof SAMPLE_KINDS;

/** The component kind of a sample or built-in content, by its name. */
export function sampleKind(name: string): string | undefined {
  return Object.hasOwn(SAMPLE_KINDS, name) ? SAMPLE_KINDS[name as SampleName] : undefined;
}

/** The sample or built-in content name of a component kind. */
export function sampleName(kind: string): string | undefined {
  return Object.entries(SAMPLE_KINDS).find(([, value]) => value === kind)?.[0];
}

type JsonSchema = NonNullable<ComponentDeclaration["properties"]>;

const text = { type: "string", minLength: 1 } as const;

const number = { type: "number" } as const;

const share = { type: "number", minimum: 0, maximum: 1 } as const;

function object(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return { type: "object", properties, required: [...required], additionalProperties: false };
}

const end = object({ target: text, key: text, x: number, y: number }, ["x", "y"]);

const arrowEnd = { enum: ["open", "filled", "dot", "none"] } as const;

const style = object({
  look: { enum: ["hand", "clean"] },
  path: { enum: ["curve", "straight", "elbow"] },
  width: number,
  dash: { type: "array", items: number },
  head: arrowEnd,
  tail: arrowEnd,
  gap: number,
  labelSize: number,
  labelColor: text,
  labelBackground: text,
});

const PROPERTIES: Readonly<Record<string, JsonSchema>> = {
  window: object({ demo: text }, ["demo"]),
  icon: object({ demo: text, blend: share }, ["demo"]),
  morph: object({ blend: share }, ["blend"]),
  work: object({ target: text }, ["target"]),
  drawing: object({}),
  link: object(
    {
      shape: { enum: ["arrow", "ring"] },
      from: end,
      to: end,
      bend: number,
      color: text,
      word: { type: "string" },
      seed: number,
      style,
    },
    ["shape", "from", "bend", "color", "seed"],
  ),
  "d3-chart": object({ visits: { type: "array", items: number } }),
  "text-circle": object({ text }),
  "text-around-shapes": object({ margin: number, fontSize: number }),
};

/** The name a board component is pinned under. */
export function componentName(kind: string): string {
  return `canvas-ir.board.${kind}`;
}

function declare(kind: string): ComponentDeclaration {
  return {
    name: componentName(kind),
    declaration: "1.0.0",
    implementation: "1.0.0",
    properties: PROPERTIES[kind] ?? object({}),
  };
}

/** Every component the board reads and writes, as the host installs them. */
export const BOARD_COMPONENTS: readonly ComponentDeclaration[] = [
  ...["window", "icon", "card", "morph", "work", "drawing", "link"],
  ...Object.values(SAMPLE_KINDS),
].map(declare);

/** The ID of the `component` pin of a kind; World IDs are unique across the file. */
export function pinId(kind: string): string {
  return `pin:${kind}`;
}

/** The `component` pin the board writes for a kind. */
export function boardPin(kind: string) {
  const { name, declaration, implementation } = declare(kind);
  const props = { name, declaration, implementation };
  return { tag: "component", id: pinId(kind), props, content: [] };
}

/** Whether a pin is one the board writes, so it is written again rather than kept. */
export function isBoardPin(node: { id?: string; props: { readonly [key: string]: unknown } }) {
  if (!node.id?.startsWith("pin:")) {
    return false;
  }
  const { props } = boardPin(node.id.slice("pin:".length));
  return BOARD_COMPONENTS.some(
    ({ name }) =>
      name === props.name &&
      node.props.name === name &&
      node.props.declaration === props.declaration &&
      node.props.implementation === props.implementation,
  );
}
