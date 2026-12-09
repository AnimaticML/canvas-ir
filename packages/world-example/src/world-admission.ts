import {
  checkComponentWrites,
  ComponentCatalog,
  componentStatus,
  mayRun,
  projectWorld,
  undeclaredWrites,
  validateWorldCandidate,
  worldSchema,
} from "@canvas-ir/world-document";
import type { ActionRole, ComponentDeclaration } from "@canvas-ir/world-document";
import { DiagnosticError } from "ml-collab-codec";
import type { AuthorityOptions, Change, Table } from "ml-collab-codec";

export type CatalogInput = ComponentCatalog | readonly ComponentDeclaration[];

export function catalogOf(input: CatalogInput): ComponentCatalog {
  return input instanceof ComponentCatalog ? input : new ComponentCatalog(input);
}

function written(before: Table, candidate: Table, catalog: ComponentCatalog) {
  const from = projectWorld(before);
  const to = projectWorld(candidate);
  if (!from.ok || !to.ok) {
    return null;
  }
  try {
    checkComponentWrites(from.value, to.value, catalog.declarations);
    return null;
  } catch (error) {
    if (error instanceof DiagnosticError) {
      return error.message;
    }
    throw error;
  }
}

/** A player may only write what the player actions of a supported instance declare. */
function playerMay(changes: readonly Change[], table: Table, catalog: ComponentCatalog) {
  const world = projectWorld(table);
  if (!world.ok) {
    return false;
  }
  const statuses = componentStatus(world.value, catalog.declarations);
  return changes.every((change) => {
    if (change.kind !== "set") {
      return false;
    }
    const status = statuses.get(change.node);
    if (status?.state !== "supported") {
      return false;
    }
    const writes = Object.values(status.declaration.actions ?? {})
      .filter((action) => mayRun("player", action.role))
      .flatMap((action) => action.writes);
    return undeclaredWrites([change], change.node, writes).length === 0;
  });
}

/**
 * The room's admission rules. Every candidate must be a valid World, may not
 * write components the catalog cannot read, and may not leave an instance
 * invalid. Authors and the system edit freely within that; a player may only
 * make the writes a player action declares. The catalog is read at each
 * decision, so components installed later apply from then on.
 */
export function admission(
  catalog: ComponentCatalog,
  roleOf: (actor: string) => ActionRole,
): AuthorityOptions {
  return {
    schema: worldSchema,
    validators: [
      (candidate) => validateWorldCandidate(candidate),
      (candidate, _changes, before) => written(before, candidate, catalog),
    ],
    authorize: (actor, changes, current) =>
      roleOf(actor) !== "player" || playerMay(changes, current, catalog),
  };
}
