// The lighting board as a World file: a baked floor, a piece and a lamp as
// `mesh` and `light` elements (canvas-ir.lighting@1). A board saved before
// those components, with `baked-floor`, `movable` and `point-light` kinds, is
// read into them.
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { lightV1, meshV1, roomOf } from "@canvas-ir/world-example/room";
import type { Room } from "@canvas-ir/world-example/room";
import {
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";

export const lightLimit = 3;

export const pieceLimit = 2;

const LIGHTING_PROFILE = "canvas-ir.lighting@1";

const TEXTURE = "./lighting-floor.png";

function requireRange(x: number, limit: number, label: string): void {
  if (!Number.isFinite(x) || Math.abs(x) > limit) {
    throw new Error(`${label} position must be between ${String(-limit)} and ${String(limit)}`);
  }
}

function pin(id: string, { name, declaration, implementation }: ComponentDeclaration) {
  return { tag: "component", id, props: { name, declaration, implementation }, content: [] };
}

function part(id: string, position: WorldPosition, extra: Readonly<Record<string, unknown>>) {
  const { x, y, z = 0 } = position;
  return { tag: "entity", id, props: { position: { x, y, z }, ...extra }, content: [] };
}

/** Where the floor, the piece and the lamp are. */
export interface LightingLayout {
  readonly floor: WorldPosition;
  readonly piece: WorldPosition;
  readonly lamp: WorldPosition;
}

const MESH = { kind: "mesh", component: "pin:mesh" };

const LIGHT = { kind: "light", component: "pin:light" };

function lightingParts({ floor, piece, lamp }: LightingLayout) {
  const sky = {
    type: "ambient",
    color: "#ffffff",
    intensity: 0.24,
    direction: { x: 0, y: 1, z: 0 },
  };
  return [
    pin("pin:mesh", meshV1),
    pin("pin:light", lightV1),
    { tag: "resource", id: "floor-bake", props: { uri: TEXTURE, type: "image/png" }, content: [] },
    part("floor", floor, {
      ...MESH,
      resource: "floor-bake",
      parameters: { shape: "ground", extent: { x: 8, y: 0, z: 8 }, unlit: true },
    }),
    part("piece", piece, {
      ...MESH,
      parameters: { shape: "sphere", radius: 0.7, color: "#9ebdcc" },
    }),
    part("sky", { x: 0, y: 0, z: 0 }, { ...LIGHT, parameters: sky }),
    part("lamp", lamp, {
      ...LIGHT,
      parameters: { type: "point", color: "#ffbf66", intensity: 1.6 },
    }),
  ];
}

/** A lighting board as a World file. */
function lightingSource(layout: LightingLayout): string {
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: "playground-lighting",
      props: {
        version: worldSchema.version,
        space: "3d",
        profile: LIGHTING_PROFILE,
        units: "m",
        y: "up",
      },
      content: lightingParts(layout),
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function legacyPosition(world: WorldSnapshot, id: string, kind: string): WorldPosition {
  const entity = world.entities.get(id);
  if (!entity || entity.kind !== kind || entity.parentId || entity.relativeTo) {
    throw new Error(`Expected a ${kind} named ${id} on the lighting board`);
  }
  return entity.position;
}

/** A board saved before mesh and light components, read into them. */
function upgraded(source: string): string {
  const table = openWorldSource(source);
  const world = table.ok ? projectWorld(table.value) : table;
  if (!world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  if (world.value.profile === LIGHTING_PROFILE) {
    return source;
  }
  const floor = world.value.entities.get("floor");
  if (world.value.resources.get(floor?.resourceId ?? "") !== TEXTURE) {
    throw new Error("The baked floor must refer to the bundled lighting texture");
  }
  return lightingSource({
    floor: legacyPosition(world.value, "floor", "baked-floor"),
    piece: legacyPosition(world.value, "piece", "movable"),
    lamp: legacyPosition(world.value, "lamp", "point-light"),
  });
}

function only<T extends { entity: { id: string; parentId?: string } }>(
  parts: readonly T[],
  id: string,
): T {
  const found = parts.find(({ entity }) => entity.id === id && !entity.parentId);
  if (!found) {
    throw new Error(`Expected ${id} on the lighting board`);
  }
  return found;
}

export class LightingBoard {
  private readonly document: AuthoringDocument;

  readonly texture: string;

  constructor(source: string) {
    this.document = new AuthoringDocument(upgraded(source), [meshV1, lightV1]);
    const { id, space, resources } = this.document.world;
    if (space !== "3d" || id !== "playground-lighting") {
      throw new Error("Expected a 3D Playground lighting board");
    }
    const floor = only(this.room.meshes, "floor");
    if (
      floor.value.shape !== "ground" ||
      resources.get(floor.entity.resourceId ?? "") !== TEXTURE
    ) {
      throw new Error("The baked floor must refer to the bundled lighting texture");
    }
    this.texture = TEXTURE;
    only(this.room.meshes, "piece");
    if (only(this.room.lights, "lamp").value.type !== "point") {
      throw new Error("The lamp must be a point light");
    }
    requireRange(this.piece.x, pieceLimit, "Piece");
    requireRange(this.lamp.x, lightLimit, "Lamp");
  }

  /** The board's meshes and lights. */
  get room(): Room {
    return roomOf(this.document.world);
  }

  /** The resources by ID, for textured meshes. */
  get resources(): ReadonlyMap<string, string> {
    return this.document.world.resources;
  }

  get floor(): WorldPosition {
    return only(this.room.meshes, "floor").entity.position;
  }

  get piece(): WorldPosition {
    return only(this.room.meshes, "piece").entity.position;
  }

  get lamp(): WorldPosition {
    return only(this.room.lights, "lamp").entity.position;
  }

  moveLamp(x: number): void {
    requireRange(x, lightLimit, "Lamp");
    this.document.move("lamp", { ...this.lamp, x });
  }

  movePiece(x: number): void {
    requireRange(x, pieceLimit, "Piece");
    this.document.move("piece", { ...this.piece, x });
  }

  source(): string {
    return this.document.exportSource();
  }
}
