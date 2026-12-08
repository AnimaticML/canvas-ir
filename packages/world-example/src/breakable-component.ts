import { pinComponent } from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldSnapshot } from "@canvas-ir/world-document";
import type { ChangeBuilder } from "ml-collab-codec";

export const BREAKABLE = "canvas-ir.breakable";

/** The smallest passage: the tile must fit through it. */
export const tileSize = 0.55;

const sizes = ["width", "height", "depth", "opening", "threshold"] as const;

function wallProblems(parameters: Readonly<Record<string, unknown>>, allowed: readonly string[]) {
  const problems = sizes
    .filter((field) => {
      const value = parameters[field];
      return typeof value !== "number" || !Number.isFinite(value) || value <= 0;
    })
    .map((field) => `Expected a positive breakable ${field}`);
  const { width, opening } = parameters;
  if (
    typeof width === "number" &&
    typeof opening === "number" &&
    (opening >= width || opening <= tileSize)
  ) {
    problems.push("The opening must be wider than the tile and narrower than the wall");
  }
  const extra = Object.keys(parameters).filter((key) => !allowed.includes(key));
  if (extra.length) {
    problems.push(`Unknown breakable ${extra.join(", ")}`);
  }
  return problems;
}

/** Version 1.0: the wall's authored size, passage and impact threshold. */
export const breakableV1: ComponentDeclaration = {
  name: BREAKABLE,
  declaration: "1.0.0",
  implementation: "1.0.0",
  validate: (parameters) => wallProblems(parameters, sizes),
};

/**
 * Version 1.1 adds one optional property, `broken`: a break committed to the
 * document by the "keep the passage open" action. Damage during play stays
 * runtime state until it is committed.
 */
export const breakableV11: ComponentDeclaration = {
  name: BREAKABLE,
  declaration: "1.1.0",
  implementation: "1.1.0",
  validate: (parameters) => [
    ...wallProblems(parameters, [...sizes, "broken"]),
    ...(parameters.broken === undefined || typeof parameters.broken === "boolean"
      ? []
      : ["Expected broken to be true or false"]),
  ],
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
