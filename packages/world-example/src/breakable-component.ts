import { pinComponent } from "@canvas-ir/world-document";
import type {
  ComponentDeclaration,
  ComponentImplementation,
  WorldSnapshot,
} from "@canvas-ir/world-document";
import type { ChangeBuilder, JsonSchema } from "ml-collab-codec";

export const BREAKABLE = "canvas-ir.breakable";

/** The smallest passage: the tile must fit through it. */
export const tileSize = 0.55;

const sizes = ["width", "height", "depth", "opening", "threshold"] as const;

const positive = { type: "number", exclusiveMinimum: 0 } as const;

function wallSchema(extra: Readonly<Record<string, JsonSchema>> = {}): JsonSchema {
  return {
    type: "object",
    properties: { ...Object.fromEntries(sizes.map((field) => [field, positive])), ...extra },
    required: sizes,
    additionalProperties: false,
  };
}

/** The passage must let the tile through and leave wall on both sides. */
function passageProblems({ width, opening }: Readonly<Record<string, unknown>>) {
  return typeof width === "number" &&
    typeof opening === "number" &&
    (opening >= width || opening <= tileSize)
    ? ["The opening must be wider than the tile and narrower than the wall"]
    : [];
}

/** Version 1.0: the wall's authored size, passage and impact threshold. */
export const breakableV1: ComponentDeclaration = {
  name: BREAKABLE,
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: wallSchema(),
  validate: passageProblems,
};

/**
 * Version 1.1 adds one optional property, `broken`: a break committed to the
 * document by the "keep the passage open" action. Damage during play stays
 * runtime state until it is committed. A player may run the action; it
 * writes only `broken`.
 */
export const breakableV11: ComponentDeclaration = {
  name: BREAKABLE,
  declaration: "1.1.0",
  implementation: "1.1.0",
  properties: wallSchema({ broken: { type: "boolean" } }),
  actions: { keepOpen: { role: "player", writes: ["broken"] } },
  events: { broke: { payload: { type: "object", properties: { impulse: { type: "number" } } } } },
  validate: passageProblems,
};

/** The code behind version 1.1's actions. */
export const breakableCode: ComponentImplementation = {
  name: BREAKABLE,
  implementation: "1.1.0",
  actions: {
    keepOpen: (builder, { entity }) => {
      builder.set(entity.id, ["parameters", "broken"], true);
    },
  },
};

/** What this build installs. */
export const breakableCatalog: readonly ComponentDeclaration[] = [breakableV11];

/**
 * The commit action: keep the passage open in the document. It writes
 * `broken` and moves the wall's pin to version 1.1 in one undoable change.
 */
export function commitBreak(builder: ChangeBuilder, world: WorldSnapshot, wallId: string): void {
  const wall = world.entities.get(wallId);
  if (!wall) {
    throw new Error(`No wall ${wallId}`);
  }
  const pinId = wall.componentId ?? "breakable";
  pinComponent(builder, pinId, breakableV11);
  if (wall.componentId === undefined) {
    builder.set(wallId, "component", pinId);
  }
  builder.set(wallId, ["parameters", "broken"], true);
}
