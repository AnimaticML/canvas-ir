import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import type { WorldEntity, WorldPosition } from "@canvas-ir/world-document";

function find(entities: ReadonlyMap<string, WorldEntity>, id: string, kind: string): WorldEntity {
  const entity = entities.get(id);
  if (!entity || entity.kind !== kind || entity.parentId || entity.relativeTo) {
    throw new Error(`Expected a ${kind} named ${id} on the lighting board`);
  }
  return entity;
}

export const lightLimit = 3;

export const pieceLimit = 2;

function requireRange(x: number, limit: number, label: string): void {
  if (!Number.isFinite(x) || Math.abs(x) > limit) {
    throw new Error(`${label} position must be between ${String(-limit)} and ${String(limit)}`);
  }
}

export class LightingBoard {
  private readonly document: AuthoringDocument;

  readonly floor: WorldPosition;

  readonly texture: string;

  constructor(source: string) {
    this.document = new AuthoringDocument(source);
    const { id, space, entities, resources } = this.document.world;
    if (space !== "3d" || id !== "playground-lighting") {
      throw new Error("Expected a 3D Playground lighting board");
    }
    const floor = find(entities, "floor", "baked-floor");
    const texture = resources.get(floor.resourceId ?? "");
    if (texture !== "./lighting-floor.png") {
      throw new Error("The baked floor must refer to the bundled lighting texture");
    }
    this.floor = floor.position;
    this.texture = texture;
    requireRange(this.piece.x, pieceLimit, "Piece");
    requireRange(this.lamp.x, lightLimit, "Lamp");
  }

  get piece(): WorldPosition {
    return find(this.document.world.entities, "piece", "movable").position;
  }

  get lamp(): WorldPosition {
    return find(this.document.world.entities, "lamp", "point-light").position;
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
