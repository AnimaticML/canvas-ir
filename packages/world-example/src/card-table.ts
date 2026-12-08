import { openWorldSource, validateWorldCandidate, worldSchema } from "@canvas-ir/world-document";
import {
  Authority,
  canonicalJson,
  ChangeBuilder,
  CONTROL_PROFILE,
  DiagnosticError,
  diffToChanges,
  exportCheckpoint,
  fromTable,
  OPERATION_FORMAT,
  projectTable,
  restoreAuthority,
} from "ml-collab-codec";
import type {
  AuthorityOptions,
  Change,
  CheckpointBundle,
  Decision,
  RequestEnvelope,
  RequestId,
  Table,
} from "ml-collab-codec";
import { worldSchemaRef } from "./world-room";

function pileOf(table: Table) {
  return [...table.values()].find((row) => row.tag === "entity" && row.props.kind === "table");
}

/** A player's play of one card. */
interface Play {
  readonly player: string;
  readonly card: string;
}

/** The rule: a player moves a card from their own hand, face up, to the public table. */
function playCard(table: Table, { player, card }: Play, builder: ChangeBuilder): boolean {
  const row = table.get(card);
  const hand = row?.parentId ? table.get(row.parentId) : undefined;
  const pile = pileOf(table);
  if (!row || hand?.props.owner !== player || !pile) {
    return false;
  }
  builder.moveNode(row.id, pile.id, pile.children.length);
  return true;
}

/** Admit exactly the edit the rule produces for this actor now, nothing else. */
function authorize(actor: string, changes: readonly Change[], table: Table): boolean {
  const [first] = changes;
  if (changes.length !== 1 || first?.kind !== "nodeMove") {
    return false;
  }
  const draft = new ChangeBuilder(table, first.origin);
  return (
    playCard(table, { player: actor, card: first.node }, draft) &&
    canonicalJson(draft.changes) === canonicalJson(changes)
  );
}

const options: AuthorityOptions = {
  schema: worldSchema,
  validators: [(candidate) => validateWorldCandidate(candidate)],
  authorize,
};

/**
 * A World card table: a public `table` entity and one `hand` entity per
 * player whose `owner` makes its cards private. The room is a plain Codec
 * authority that re-runs the rule for every play; each participant receives
 * only the projection its grant allows. Its checkpoint stays in the room.
 */
export class CardTable {
  private constructor(readonly authority: Authority) {}

  static open(documentId: string, source: string): CardTable {
    const opened = openWorldSource(source);
    if (!opened.ok) {
      throw new DiagnosticError(opened.diagnostics);
    }
    return new CardTable(Authority.create(documentId, "epoch-1", opened.value, options));
  }

  /** Resume from the room's checkpoint; the rule is installed again, not stored. */
  static restore(checkpoint: CheckpointBundle): CardTable {
    return new CardTable(restoreAuthority(checkpoint, [], worldSchema, options));
  }

  view(principal: string): Table {
    return projectTable(this.authority.getTable(), worldSchema, principal);
  }

  /** The cards a participant can see, by ID. */
  visibleCards(principal: string): string[] {
    return [...this.view(principal).values()]
      .filter((row) => row.tag === "entity" && row.props.kind === "card")
      .map((row) => row.id)
      .sort();
  }

  /**
   * The room's envelope for a player's play. The room keeps it while the
   * play is in flight, so a retry sends the same bytes.
   */
  play(move: Play, request: RequestId): RequestEnvelope {
    const table = this.authority.getTable();
    const draft = new ChangeBuilder(table, request);
    const changes = playCard(table, move, draft) ? draft.changes : [];
    return {
      profile: CONTROL_PROFILE,
      opFormat: OPERATION_FORMAT,
      ...this.authority.scope(),
      ...request,
      baseRevision: this.authority.getRevision(),
      changes,
      meta: {},
    };
  }

  /** Decide a play; the result says what each participant may learn of it. */
  submit(envelope: RequestEnvelope, actor: string) {
    const before = this.authority.getTable();
    const decision: Decision = this.authority.submit(envelope, { actor });
    const after = this.authority.getTable();
    return {
      decision,
      /** The change as this participant sees it: their projection before and after. */
      seenBy: (principal: string) =>
        diffToChanges(
          projectTable(before, worldSchema, principal),
          fromTable(projectTable(after, worldSchema, principal), worldSchema.id, "2").root,
          envelope,
        ),
    };
  }

  checkpoint(): CheckpointBundle {
    return exportCheckpoint(this.authority, worldSchemaRef);
  }
}
