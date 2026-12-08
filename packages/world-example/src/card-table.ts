import { openWorldSource, validateWorldCandidate, worldSchema } from "@canvas-ir/world-document";
import { DiagnosticError, RestrictedAuthority } from "ml-collab-codec";
import type { ActionHandler, Table } from "ml-collab-codec";

/**
 * A World card table: a public `table` entity and one `hand` entity per
 * player whose `owner` makes its cards private. The room holds the full
 * state; each participant receives the projection its grant allows.
 */
export function openCardTable(documentId: string, source: string): RestrictedAuthority {
  const opened = openWorldSource(source);
  if (!opened.ok) {
    throw new DiagnosticError(opened.diagnostics);
  }
  const room = new RestrictedAuthority(worldSchema, documentId, "epoch-1", opened.value, [
    (candidate) => validateWorldCandidate(candidate),
  ]);
  room.registerAction(
    "playCard",
    (...[table, player, params, builder]: Parameters<ActionHandler>) => {
      const card = typeof params.card === "string" ? table.get(params.card) : undefined;
      const hand = card?.parentId ? table.get(card.parentId) : undefined;
      const pile = tableOf(table);
      if (!card || hand?.props.owner !== player || !pile) {
        return false;
      }
      // The rule: a played card moves, face up, to the public table.
      builder.moveNode(card.id, pile.id, pile.children.length);
      return true;
    },
  );
  return room;
}

function tableOf(table: Table) {
  return [...table.values()].find((row) => row.tag === "entity" && row.props.kind === "table");
}

/** The cards a participant can see, by ID. */
export function visibleCards(room: RestrictedAuthority, principal: string): string[] {
  return [...room.view(principal).values()]
    .filter((row) => row.tag === "entity" && row.props.kind === "card")
    .map((row) => row.id)
    .sort();
}
