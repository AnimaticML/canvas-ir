import type { IRDocument, JsonValue } from "canvas-ir";
import type { WorldEntity } from "@canvas-ir/world-document";
import { componentName, sampleKind, sampleName } from "./board-components";
import { fromLink } from "./board-links";
import type { LinkParameters } from "./board-links";
import { componentId } from "./board-state";

/**
 * Board profile 2 saves each element under the component it is: `kind` and
 * the pinned `component` name it, and the ID's prefix says where it sits on
 * the board. Reading maps it to the profile 1 shape the layout reads, so one
 * reader checks both.
 */
export interface ReadEntity {
  readonly entity: WorldEntity;
  readonly drawing?: IRDocument;
}

type Parameters = { readonly [key: string]: JsonValue };

function split(id: string): { category: string; name: string } | undefined {
  const at = id.indexOf(":");
  if (at < 0) {
    return undefined;
  }
  const category = id.slice(0, at);
  const name = decodeURIComponent(id.slice(at + 1));
  return componentId(category, name) === id ? { category, name } : undefined;
}

const KINDS: Readonly<Record<string, string>> = {
  windows: "window",
  icons: "icon",
  widget: "morph",
  work: "work",
  drawing: "drawing",
  link: "link",
};

/** The kind a placed element of this category and name is saved under. */
export function placedKind(category: string, name: string): string | undefined {
  return category === "content" ? (sampleKind(name) ?? "card") : KINDS[category];
}

function placed(category: string, name: string, parameters: Parameters): Parameters {
  const { demo, ...rest } = parameters;
  if (demo !== undefined && demo !== name) {
    throw new Error(`The ${category} ${name} shows ${JSON.stringify(demo)}`);
  }
  return { name, component: name, ...rest };
}

function legacyParameters(category: string, name: string, entity: WorldEntity): Parameters {
  const parameters: Parameters = entity.parameters ?? {};
  switch (category) {
    case "content":
    case "windows":
    case "icons":
      return placed(category, name, parameters);
    case "widget":
      return { name, component: "morph", ...parameters };
    case "sample":
      return { name, component: sampleName(entity.kind) ?? entity.kind, ...parameters };
    default:
      return { name, ...parameters };
  }
}

function expectedKind(category: string, name: string, entity: WorldEntity): string | undefined {
  return category === "sample"
    ? sampleName(entity.kind) && entity.kind
    : placedKind(category, name);
}

/**
 * Why a profile 2 element is not one the board reads, or how the board reads
 * it. Throws when it is a board element with invalid data.
 */
export function readTyped(
  entity: WorldEntity,
  pin: string | undefined,
  drawing?: IRDocument,
): string | ReadEntity {
  const at = split(entity.id);
  if (!at || expectedKind(at.category, at.name, entity) !== entity.kind) {
    return `kind "${entity.kind}" does not fit the board ID ${entity.id}`;
  }
  if (pin !== componentName(entity.kind)) {
    return `it pins ${pin ?? "no component"}, not ${componentName(entity.kind)}`;
  }
  const { category, name } = at;
  const parameters = legacyParameters(category, name, entity);
  if (category !== "link") {
    return { entity: { ...entity, kind: category, parameters }, ...(drawing ? { drawing } : {}) };
  }
  if (!drawing) {
    throw new Error(`Missing drawing data for link ${name}`);
  }
  return {
    entity: { ...entity, id: componentId("drawing", name), kind: "drawing", parameters: { name } },
    drawing: fromLink(drawing, entity.parameters as unknown as LinkParameters),
  };
}
