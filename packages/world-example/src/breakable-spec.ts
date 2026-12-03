import type { WorldEntity } from "@canvas-ir/world-document";
import { AuthoringDocument } from "./authoring";

function positive(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    throw new Error(`Expected a positive breakable ${field}`);
  }
  return value;
}

function wallSpec(entity: WorldEntity) {
  const properties = entity.parameters ?? {};
  const width = positive(properties.width, "width");
  const opening = positive(properties.opening, "opening");
  if (opening >= width || opening <= tileSize) {
    throw new Error("The opening must be wider than the tile and narrower than the wall");
  }
  return {
    id: entity.id,
    position: entity.worldPosition,
    width,
    opening,
    height: positive(properties.height, "height"),
    depth: positive(properties.depth, "depth"),
    threshold: positive(properties.threshold, "threshold"),
  };
}

export const tileSize = 0.55;

export function breakableSpec(source: string) {
  const { space, entities } = new AuthoringDocument(source).world;
  const wall = [...entities.values()].find(({ kind }) => kind === "breakable");
  const tile = [...entities.values()].find(({ kind }) => kind === "movable");
  if (space !== "3d" || entities.size !== 2 || !wall || !tile) {
    throw new Error("A breakable board requires one wall and one movable tile in a 3D world");
  }
  return { wall: wallSpec(wall), tile: { id: tile.id, position: tile.worldPosition } };
}
