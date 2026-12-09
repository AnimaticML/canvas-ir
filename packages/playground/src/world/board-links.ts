import { fromMeta } from "@canvas-ir/toolkit";
import type { Connector, End } from "@canvas-ir/toolkit";
import type { Group, IRDocument, JsonValue } from "canvas-ir";
import { componentId } from "./board-state";
import { drawingId } from "./drawing-root";

/**
 * A connector is a `link` element. Its ends name the World elements they
 * hold by ID (`target`); a key the board cannot name that way is kept as
 * `key`. The drawn arrow stays a native drawing inside the link.
 */
interface LinkEnd {
  readonly target?: string;
  readonly key?: string;
  readonly x: number;
  readonly y: number;
}

export interface LinkParameters {
  readonly shape: Connector["kind"];
  readonly from: LinkEnd;
  readonly to?: LinkEnd;
  readonly bend: number;
  readonly color: string;
  readonly word?: string;
  readonly seed: number;
}

const CATEGORIES: Readonly<Record<string, string>> = {
  icon: "icons",
  content: "content",
  window: "windows",
};

function targetOf(key: string): string | undefined {
  const at = key.indexOf(":");
  const [prefix, rest] = [key.slice(0, at), key.slice(at + 1)];
  const category = CATEGORIES[prefix];
  if (category) {
    return componentId(category, rest);
  }
  return prefix === "board" && !rest.includes(":") ? rest : undefined;
}

function keyOf(target: string): string {
  const at = target.indexOf(":");
  if (at < 0) {
    return `board:${target}`;
  }
  const category = target.slice(0, at);
  const prefix = Object.keys(CATEGORIES).find((key) => CATEGORIES[key] === category);
  if (prefix === undefined) {
    throw new Error(`A link cannot hold ${target}`);
  }
  return `${prefix}:${decodeURIComponent(target.slice(at + 1))}`;
}

function linkEnd({ key, x, y }: End): LinkEnd {
  const target = key === undefined ? undefined : targetOf(key);
  return target === undefined ? { ...(key === undefined ? {} : { key }), x, y } : { target, x, y };
}

function connectorEnd({ target, key, x, y }: LinkEnd): End {
  const held = target === undefined ? key : keyOf(target);
  return held === undefined ? { x, y } : { key: held, x, y };
}

function rootOf(drawing: IRDocument): Group | undefined {
  const id = drawingId(drawing);
  return drawing.groups?.find((group) => group.id === id);
}

/** The connector a drawing holds in its root group's meta, if it is one. */
export function connectorOf(drawing: IRDocument): Connector | null {
  return fromMeta(rootOf(drawing)?.meta);
}

/** A connector's link parameters, and its drawing without the connector in its meta. */
export function toLink(drawing: IRDocument, connector: Connector) {
  const { kind, from, to, word, style, ...rest } = connector;
  const parameters = JSON.parse(
    JSON.stringify({
      shape: kind,
      from: linkEnd(from),
      ...(to ? { to: linkEnd(to) } : {}),
      ...rest,
      ...(word === undefined ? {} : { word }),
      ...(style ? { style } : {}),
    }),
  ) as LinkParameters;
  const root = rootOf(drawing);
  const groups = (drawing.groups ?? []).map((group) => {
    if (group !== root) {
      return group;
    }
    const meta = Object.entries(group.meta ?? {}).filter(([key]) => key !== "connector");
    return { ...group, meta: Object.fromEntries(meta) };
  });
  return { parameters, drawing: { ...drawing, groups } };
}

/** The drawing with the link's connector back in its root group's meta. */
export function fromLink(drawing: IRDocument, parameters: LinkParameters): IRDocument {
  const { shape, from, to, ...rest } = parameters;
  const connector = {
    kind: shape,
    from: connectorEnd(from),
    ...(to ? { to: connectorEnd(to) } : {}),
    ...rest,
  };
  const root = rootOf(drawing);
  const groups = (drawing.groups ?? []).map((group) =>
    group === root
      ? { ...group, meta: { ...group.meta, connector: connector as unknown as JsonValue } }
      : group,
  );
  return { ...drawing, groups };
}
