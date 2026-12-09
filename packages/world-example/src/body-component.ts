import { componentStatus } from "@canvas-ir/world-document";
import type {
  ComponentDeclaration,
  ComponentStatus,
  WorldEntity,
  WorldSnapshot,
} from "@canvas-ir/world-document";
import type { JsonSchema } from "ml-collab-codec";
import { playPieces } from "./play-pieces";

export const BODY = "canvas-ir.body";

/**
 * A rigid body's collider: a box with an edge `size`, a sphere or a capsule
 * with a `radius`, and a capsule's `height` end to end. Version 1.1 adds two
 * shapes read off the thing's drawing: its convex `hull`, and its `outline`
 * for static ground of any shape. Version 1.2 lets a box have three edges,
 * its `extent` along x, y and z, in place of one `size`.
 */
export interface Collider {
  readonly shape: "box" | "sphere" | "capsule" | "hull" | "outline";
  readonly size?: number;
  readonly extent?: { readonly x: number; readonly y: number; readonly z: number };
  readonly radius?: number;
  readonly height?: number;
}

/** The physical properties of a thing; a mass of 0 makes it static. */
export interface Body {
  readonly mass: number;
  readonly friction: number;
  readonly restitution: number;
  readonly collider: Collider;
}

const positive = { type: "number", exclusiveMinimum: 0 } as const;

const extent: JsonSchema = {
  type: "object",
  properties: { x: positive, y: positive, z: positive },
  required: ["x", "y", "z"],
  additionalProperties: false,
};

function colliderSchema(
  shapes: readonly Collider["shape"][],
  extra: Readonly<Record<string, JsonSchema>> = {},
): JsonSchema {
  return {
    type: "object",
    properties: {
      shape: { enum: [...shapes] },
      size: positive,
      radius: positive,
      height: positive,
      ...extra,
    },
    required: ["shape"],
    additionalProperties: false,
  };
}

const NEEDS: Readonly<Record<Collider["shape"], readonly (keyof Collider)[]>> = {
  box: ["size"],
  sphere: ["radius"],
  capsule: ["radius", "height"],
  hull: [],
  outline: [],
};

function colliderProblems(parameters: Readonly<Record<string, unknown>>): string[] {
  const value = parameters.collider as Collider | undefined;
  const needs = value ? NEEDS[value.shape] : [];
  return needs
    .filter((field) => value?.[field] === undefined && !(field === "size" && value?.extent))
    .map((field) => `A ${String(value?.shape)} collider needs ${field}`);
}

function bodySchema(collider: JsonSchema): JsonSchema {
  return {
    type: "object",
    properties: {
      mass: { type: "number", minimum: 0 },
      friction: { type: "number", minimum: 0 },
      restitution: { type: "number", minimum: 0, maximum: 1 },
      collider,
    },
    required: ["mass", "friction", "restitution", "collider"],
    additionalProperties: false,
  };
}

/**
 * A `body` is its own element, a child of the thing it makes physical, so a
 * thing keeps its own component and gains physics by composition. Physics
 * hosts read it; other consumers keep it as authored.
 */
export const bodyV1: ComponentDeclaration = {
  name: BODY,
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: bodySchema(colliderSchema(["box", "sphere", "capsule"])),
  validate: colliderProblems,
};

const SHAPES = ["box", "sphere", "capsule", "hull", "outline"] as const;

/** Version 1.1 adds the drawn colliders, `hull` and `outline`, for 2D hosts. */
export const bodyV11: ComponentDeclaration = {
  ...bodyV1,
  declaration: "1.1.0",
  implementation: "1.1.0",
  properties: bodySchema(colliderSchema(SHAPES)),
};

/** Version 1.2 adds a box's three edges, `extent`, for things that are not cubes. */
export const bodyV12: ComponentDeclaration = {
  ...bodyV1,
  declaration: "1.2.0",
  implementation: "1.2.0",
  properties: bodySchema(colliderSchema(SHAPES, { extent })),
};

/** Whether an entity is a body attached to its parent. */
export function isBody(entity: WorldEntity): boolean {
  return entity.kind === "body" && entity.parentId !== undefined;
}

/**
 * Before bodies were authored, play pieces took their physics from `kind`.
 * Files without a body keep that behavior.
 */
function inferredBody(entity: WorldEntity): Body | undefined {
  const size = playPieces.get(entity.kind)?.size ?? 1;
  const box = { shape: "box", size } as const;
  if (entity.kind === "movable") {
    return { mass: 1, friction: 0, restitution: 0, collider: box };
  }
  return entity.kind === "obstacle"
    ? { mass: 0, friction: 0, restitution: 0, collider: box }
    : undefined;
}

function authoredBody(entity: WorldEntity, status: ComponentStatus | undefined): Body {
  if (status?.state === "supported") {
    return entity.parameters as unknown as Body;
  }
  const reason = status?.state === "invalid" ? status.problems.join("; ") : status?.reason;
  throw new Error(`Body ${entity.id} cannot be read: ${reason ?? "it pins no component"}`);
}

/**
 * The body of each thing that has one: its authored `body` child when the
 * pinned declaration reads it, otherwise the body its kind implied. A body
 * whose data is invalid or whose version is unknown is an error, not a guess.
 */
export function bodiesOf(world: WorldSnapshot): Map<string, Body> {
  const statuses = componentStatus(world, [bodyV1, bodyV11, bodyV12]);
  const bodies = new Map<string, Body>();
  for (const entity of world.entities.values()) {
    if (entity.parentId !== undefined && isBody(entity)) {
      bodies.set(entity.parentId, authoredBody(entity, statuses.get(entity.id)));
    }
  }
  for (const entity of world.entities.values()) {
    const inferred = bodies.has(entity.id) || isBody(entity) ? undefined : inferredBody(entity);
    if (inferred) {
      bodies.set(entity.id, inferred);
    }
  }
  return bodies;
}
