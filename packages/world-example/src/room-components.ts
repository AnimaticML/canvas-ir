// The parts of a 3D room as components: a `mesh` (a shape, its color, and its
// texture by the entity's `resource`), a `light`, and a `surface` that shows
// another document, named by the entity's `document` reference. Each is an
// element placed and turned like any other (schema version 3); a room reads
// them with `roomOf` and refuses what it cannot read.
import { componentStatus } from "@canvas-ir/world-document";
import type {
  ComponentDeclaration,
  ComponentStatus,
  WorldEntity,
  WorldSnapshot,
} from "@canvas-ir/world-document";
import type { JsonSchema } from "ml-collab-codec";

export const MESH = "canvas-ir.mesh";

export const LIGHT = "canvas-ir.light";

export const SURFACE = "canvas-ir.surface";

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/**
 * A shape: a box with an `extent` along x, y and z, a sphere or a cylinder
 * with a `radius` (and a cylinder's `height` along y), or flat ground with an
 * `extent` along x and z. `unlit` shows its color or texture as it is.
 */
export interface MeshShape {
  readonly shape: "box" | "sphere" | "cylinder" | "ground";
  readonly extent?: Vec3;
  readonly radius?: number;
  readonly height?: number;
  readonly color?: string;
  readonly unlit?: boolean;
}

/**
 * A light: `ambient` from the sky along `direction` with a `ground` color
 * from below, `directional` along `direction`, or a `point` at the entity's
 * position. `shadows` makes the things in the room cast shadows from it.
 */
export interface Light {
  readonly type: "ambient" | "directional" | "point";
  readonly color: string;
  readonly intensity: number;
  readonly direction?: Vec3;
  readonly ground?: string;
  readonly shadows?: boolean;
}

/**
 * A surface `width` by `height` meters that shows the document its entity
 * references. A `window` names the part of that document it shows; without
 * one it shows all of it.
 */
export interface Surface {
  readonly width: number;
  readonly height: number;
  readonly window?: string;
}

const positive = { type: "number", exclusiveMinimum: 0 } as const;

const number = { type: "number" } as const;

const color = { type: "string", pattern: "^#[0-9a-fA-F]{6}$" } as const;

const vec3: JsonSchema = {
  type: "object",
  properties: { x: number, y: number, z: number },
  required: ["x", "y", "z"],
  additionalProperties: false,
};

function object(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
): JsonSchema {
  return { type: "object", properties, required: [...required], additionalProperties: false };
}

function needs(
  table: Readonly<Record<string, readonly string[]>>,
  key: string,
): (parameters: Readonly<Record<string, unknown>>) => string[] {
  return (parameters) => {
    const type = String(parameters[key]);
    return (table[type] ?? [])
      .filter((field) => parameters[field] === undefined)
      .map((field) => `A ${type} needs ${field}`);
  };
}

export const meshV1: ComponentDeclaration = {
  name: MESH,
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: object(
    {
      shape: { enum: ["box", "sphere", "cylinder", "ground"] },
      extent: vec3,
      radius: positive,
      height: positive,
      color,
      unlit: { type: "boolean" },
    },
    ["shape"],
  ),
  validate: needs(
    { box: ["extent"], sphere: ["radius"], cylinder: ["radius", "height"], ground: ["extent"] },
    "shape",
  ),
};

export const lightV1: ComponentDeclaration = {
  name: LIGHT,
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: object(
    {
      type: { enum: ["ambient", "directional", "point"] },
      color,
      intensity: { type: "number", minimum: 0 },
      direction: vec3,
      ground: color,
      shadows: { type: "boolean" },
    },
    ["type", "color", "intensity"],
  ),
  validate: needs({ ambient: ["direction"], directional: ["direction"] }, "type"),
};

export const surfaceV1: ComponentDeclaration = {
  name: SURFACE,
  declaration: "1.0.0",
  implementation: "1.0.0",
  properties: object(
    { width: positive, height: positive, window: { type: "string", minLength: 1 } },
    ["width", "height"],
  ),
};

/** A part of the room: its element and what its component says. */
export interface Part<T> {
  readonly entity: WorldEntity;
  readonly value: T;
}

export interface Room {
  readonly meshes: readonly Part<MeshShape>[];
  readonly lights: readonly Part<Light>[];
  readonly surfaces: readonly Part<Surface>[];
}

function unread(entity: WorldEntity, status: ComponentStatus | undefined): Error {
  let reason = "it pins no component";
  if (status?.state === "invalid") {
    reason = status.problems.join("; ");
  } else if (status && status.state !== "supported") {
    reason = status.reason;
  }
  return new Error(`The room cannot read ${entity.id}: ${reason}`);
}

function partsOf<T>(
  world: WorldSnapshot,
  statuses: ReadonlyMap<string, ComponentStatus>,
  name: string,
): Part<T>[] {
  const parts: Part<T>[] = [];
  for (const entity of world.entities.values()) {
    const status = statuses.get(entity.id);
    const pinned = entity.componentId ? world.components.get(entity.componentId) : undefined;
    if (pinned?.name !== name) {
      continue;
    }
    if (status?.state !== "supported") {
      throw unread(entity, status);
    }
    parts.push({ entity, value: entity.parameters as unknown as T });
  }
  return parts;
}

function checkSurfaces(world: WorldSnapshot, surfaces: readonly Part<Surface>[]): void {
  const blank = surfaces.find(({ entity }) => !world.documents.has(entity.documentId ?? ""));
  if (blank) {
    throw new Error(`Surface ${blank.entity.id} must reference a document`);
  }
}

/**
 * The meshes, lights and surfaces of a world.
 * An element that pins one of these components but cannot be read, by
 * its version or its data, is an error; elements of other components are
 * left to their own hosts.
 */
export function roomOf(world: WorldSnapshot): Room {
  const statuses = componentStatus(world, [meshV1, lightV1, surfaceV1]);
  const surfaces = partsOf<Surface>(world, statuses, SURFACE);
  checkSurfaces(world, surfaces);
  return {
    meshes: partsOf<MeshShape>(world, statuses, MESH),
    lights: partsOf<Light>(world, statuses, LIGHT),
    surfaces,
  };
}
