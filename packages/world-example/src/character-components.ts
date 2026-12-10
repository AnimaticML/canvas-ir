// Characters as World elements. A `character` is a rigged model, named by its
// element's `resource` (a glTF). It gains more by composition, as child
// elements: a `motion` plays a recorded take, named by its own `resource`, and
// a `face` drives the face. Big content stays a resource with a media type and
// a digest; the World holds only what an author edits.
import { componentStatus } from "@canvas-ir/world-document";
import type {
  ComponentDeclaration,
  ComponentStatus,
  WorldEntity,
  WorldResource,
  WorldSnapshot,
} from "@canvas-ir/world-document";
import type { JsonSchema } from "ml-collab-codec";

export const CHARACTER = "canvas-ir.character";

export const MOTION = "canvas-ir.motion";

export const FACE = "canvas-ir.face";

/** A character: its standing `height` in meters, when it is scaled to one; otherwise the model's own. */
export interface CharacterValue {
  readonly height?: number;
}

/**
 * A take played on its character: from `start` seconds into the take, at
 * `rate` times its speed, looping or holding its last frame. `person` picks
 * someone else the take saw, by their id; without it, the take's own person.
 */
export interface MotionValue {
  readonly start: number;
  readonly rate: number;
  readonly loop: boolean;
  readonly person?: number;
}

/**
 * What drives the face: the face recorded in the character's `motion`, or a
 * `camera` tracking one live. `weights` are expression shapes held on top,
 * each from 0 to 1, by the shape's name.
 */
export interface FaceValue {
  readonly from: "motion" | "camera";
  readonly weights?: Readonly<Record<string, number>>;
}

function object(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[],
): JsonSchema {
  return { type: "object", properties, required: [...required], additionalProperties: false };
}

function declare(name: string, properties: JsonSchema): ComponentDeclaration {
  return { name, declaration: "1.0.0", implementation: "1.0.0", properties };
}

export const characterV1 = declare(
  CHARACTER,
  object({ height: { type: "number", exclusiveMinimum: 0 } }, []),
);

export const motionV1 = declare(
  MOTION,
  object(
    {
      start: { type: "number", minimum: 0 },
      rate: { type: "number", exclusiveMinimum: 0 },
      loop: { type: "boolean" },
      person: { type: "integer", minimum: 0 },
    },
    ["start", "rate", "loop"],
  ),
);

export const faceV1 = declare(
  FACE,
  object(
    {
      from: { enum: ["motion", "camera"] },
      weights: {
        type: "object",
        additionalProperties: { type: "number", minimum: 0, maximum: 1 },
      },
    },
    ["from"],
  ),
);

/** An element of one of these components, with its value and, where it names one, its resource. */
export interface Part<T> {
  readonly entity: WorldEntity;
  readonly value: T;
}

export interface Character extends Part<CharacterValue> {
  /** The rigged model. */
  readonly model: WorldResource;
  readonly motion?: Part<MotionValue> & { readonly take: WorldResource };
  readonly face?: Part<FaceValue>;
}

type Statuses = ReadonlyMap<string, ComponentStatus>;

function pinned(world: WorldSnapshot, entity: WorldEntity): string | undefined {
  return entity.componentId ? world.components.get(entity.componentId)?.name : undefined;
}

function read<T>(entity: WorldEntity, statuses: Statuses): Part<T> {
  const status = statuses.get(entity.id);
  if (status?.state === "supported") {
    return { entity, value: entity.parameters as unknown as T };
  }
  let reason = "it pins no component";
  if (status?.state === "invalid") {
    reason = status.problems.join("; ");
  } else if (status) {
    reason = status.reason;
  }
  throw new Error(`${entity.id} cannot be read: ${reason}`);
}

function resourceOf(world: WorldSnapshot, entity: WorldEntity, what: string): WorldResource {
  const resource = world.resourceEntries.get(entity.resourceId ?? "");
  if (!resource) {
    throw new Error(`${entity.id} must name its ${what} as a resource`);
  }
  return resource;
}

function childOf(world: WorldSnapshot, parent: WorldEntity, name: string): WorldEntity | undefined {
  const children = [...world.entities.values()].filter(
    (entity) => entity.parentId === parent.id && pinned(world, entity) === name,
  );
  if (children.length > 1) {
    throw new Error(`${parent.id} has more than one ${name}`);
  }
  return children[0];
}

function characterOf(world: WorldSnapshot, entity: WorldEntity, statuses: Statuses): Character {
  const motion = childOf(world, entity, MOTION);
  const face = childOf(world, entity, FACE);
  return {
    ...read<CharacterValue>(entity, statuses),
    model: resourceOf(world, entity, "model"),
    ...(motion && {
      motion: { ...read<MotionValue>(motion, statuses), take: resourceOf(world, motion, "take") },
    }),
    ...(face && { face: read<FaceValue>(face, statuses) }),
  };
}

/**
 * The characters of a world, each with its model, and its motion and face
 * when it has them. A character, motion or face that cannot be read, by its
 * version or its data, or that misses its resource, is an error, not a guess.
 * A motion or face outside a character is too.
 */
export function charactersOf(world: WorldSnapshot): Character[] {
  const statuses = componentStatus(world, [characterV1, motionV1, faceV1]);
  const stray = [...world.entities.values()].find((entity) => {
    const name = pinned(world, entity);
    const parent = world.entities.get(entity.parentId ?? "");
    return (name === MOTION || name === FACE) && (!parent || pinned(world, parent) !== CHARACTER);
  });
  if (stray) {
    throw new Error(`${stray.id} must be a child of a character`);
  }
  return [...world.entities.values()]
    .filter((entity) => pinned(world, entity) === CHARACTER)
    .map((entity) => characterOf(world, entity, statuses));
}
