import { componentStatus, parameterProblems } from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldEntity, WorldSnapshot } from "@canvas-ir/world-document";
import { AuthoringDocument } from "./authoring";
import { BREAKABLE, breakableCatalog, breakableV1 } from "./breakable-component";

export { tileSize } from "./breakable-component";

function wallSpec(entity: WorldEntity) {
  const parameters = entity.parameters ?? {};
  const number = (field: string) => parameters[field] as number;
  return {
    id: entity.id,
    position: entity.worldPosition,
    width: number("width"),
    opening: number("opening"),
    height: number("height"),
    depth: number("depth"),
    threshold: number("threshold"),
    broken: parameters.broken === true,
  };
}

function isWall(world: WorldSnapshot, entity: WorldEntity): boolean {
  const pin =
    entity.componentId === undefined ? undefined : world.components.get(entity.componentId);
  return pin ? pin.name === BREAKABLE : entity.kind === "breakable";
}

/**
 * Check the wall against the installed declarations. A wall without a pin is
 * read as version 1.0, which is what version 1 files hold.
 */
function checkWall(
  world: WorldSnapshot,
  wall: WorldEntity,
  catalog: readonly ComponentDeclaration[],
) {
  if (wall.componentId === undefined) {
    const problems = parameterProblems(breakableV1, wall.parameters ?? {});
    if (problems.length) {
      throw new Error(problems.join("; "));
    }
    return;
  }
  const status = componentStatus(world, catalog).get(wall.id);
  if (status?.state === "invalid") {
    throw new Error(status.problems.join("; "));
  }
  if (status && status.state !== "supported") {
    throw new Error(status.reason);
  }
}

export function breakableSpec(source: string, catalog = breakableCatalog) {
  const world = new AuthoringDocument(source).world;
  const { space, entities } = world;
  const wall = [...entities.values()].find((entity) => isWall(world, entity));
  const tile = [...entities.values()].find(({ kind }) => kind === "movable");
  if (space !== "3d" || entities.size !== 2 || !wall || !tile) {
    throw new Error("A breakable board requires one wall and one movable tile in a 3D world");
  }
  checkWall(world, wall, catalog);
  return { wall: wallSpec(wall), tile: { id: tile.id, position: tile.worldPosition } };
}
