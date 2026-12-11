// What the Animanta editor does to shape a room World, as Codec writes: add a
// piece (a box, a sphere, a cylinder or a lamp), turn an entity about the
// vertical, recolor it, or remove it. Pieces pin the room components they
// need, so a World that had none can grow into a room.
import {
  insertEntity,
  pinComponent,
  removeEntity,
  setEntityParameters,
  turnEntity,
} from "@canvas-ir/world-document";
import type { WorldPosition, WorldRotation, WorldSnapshot } from "@canvas-ir/world-document";
import { lightV1, meshV1 } from "@canvas-ir/world-example/room";
import type { ChangeBuilder } from "ml-collab-codec";

export const PIECES = {
  box: {
    label: "Box",
    kind: "mesh",
    parameters: { shape: "box", extent: { x: 0.6, y: 0.6, z: 0.6 }, color: "#d97706" },
  },
  sphere: {
    label: "Ball",
    kind: "mesh",
    parameters: { shape: "sphere", radius: 0.3, color: "#2563eb" },
  },
  cylinder: {
    label: "Column",
    kind: "mesh",
    parameters: { shape: "cylinder", radius: 0.2, height: 1.2, color: "#9ca3af" },
  },
  lamp: {
    label: "Lamp",
    kind: "light",
    parameters: { type: "point", color: "#fff4e0", intensity: 0.8 },
  },
} as const;

export type Piece = keyof typeof PIECES;

type Write = (builder: ChangeBuilder) => void;

/** The pin a World already has for a component, or the one a piece adds. */
function pinFor(world: WorldSnapshot, name: string, fallback: string): string {
  for (const component of world.components.values()) {
    if (component.name === name) {
      return component.id;
    }
  }
  return fallback;
}

/** An ID for a new piece that the World does not use yet. */
function freshId(world: WorldSnapshot, piece: Piece): string {
  const taken = new Set([
    ...world.entities.keys(),
    ...world.components.keys(),
    ...world.cameras.keys(),
  ]);
  let index = 1;
  while (taken.has(`${piece}-${String(index)}`)) {
    index += 1;
  }
  return `${piece}-${String(index)}`;
}

/** Adds a piece at `position`, pinning its component if the World has no pin for it. */
export function addPiece(
  world: WorldSnapshot,
  piece: Piece,
  position: WorldPosition,
): { id: string; write: Write } {
  const { kind, parameters } = PIECES[piece];
  const declaration = kind === "mesh" ? meshV1 : lightV1;
  const pin = pinFor(world, declaration.name, `pin:${kind}`);
  const id = freshId(world, piece);
  return {
    id,
    write: (builder) => {
      if (!world.components.has(pin)) {
        pinComponent(builder, pin, declaration);
      }
      insertEntity(builder, {
        id,
        kind,
        component: pin,
        position,
        parameters: structuredClone(parameters),
      });
    },
  };
}

/** The quaternion for a turn of `degrees` about the vertical. */
function yawRotation(degrees: number): WorldRotation {
  const half = (degrees * Math.PI) / 360;
  return { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) };
}

/** How far an entity is turned about the vertical, in whole degrees. */
export function yawOf(rotation: WorldRotation | undefined): number {
  if (!rotation || "angle" in rotation) {
    return 0;
  }
  const degrees =
    (Math.atan2(
      2 * (rotation.w * rotation.y + rotation.x * rotation.z),
      1 - 2 * (rotation.y ** 2 + rotation.x ** 2),
    ) *
      180) /
    Math.PI;
  return Math.round(degrees * 10) / 10;
}

export function turn(id: string, degrees: number): Write {
  return (builder) => {
    turnEntity(builder, id, degrees === 0 ? undefined : yawRotation(degrees));
  };
}

export function recolor(world: WorldSnapshot, id: string, color: string): Write {
  const parameters = { ...(world.entities.get(id)?.parameters ?? {}), color };
  return (builder) => {
    setEntityParameters(builder, id, parameters);
  };
}

export function remove(id: string): Write {
  return (builder) => {
    removeEntity(builder, id);
  };
}
