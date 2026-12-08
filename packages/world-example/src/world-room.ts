import {
  applyWorldChanges,
  checkComponentWrites,
  openWorldSource,
  projectWorld,
  validateWorldCandidate,
  worldSchema,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration } from "@canvas-ir/world-document";
import {
  Authority,
  DiagnosticError,
  SequenceAllocator,
  captureBootstrap,
  exportCheckpoint,
  invertChanges,
  joinClient,
  requestKey,
  restoreAuthority,
} from "ml-collab-codec";
import type {
  CandidateValidator,
  CheckpointBundle,
  Client,
  ClientSession,
  Decision,
  RequestEnvelope,
  RequestId,
  Table,
} from "ml-collab-codec";

export const worldSchemaRef = { id: worldSchema.id, version: worldSchema.version };

/** Where an accepted runtime commit came from: its request, the World revision the run read, and the run's tick. */
export interface Provenance {
  readonly request: RequestId;
  readonly actor: string;
  readonly baseRevision: number;
  readonly tick: number;
  readonly committedRevision: number;
}

/** What the room keeps to resume one participant. */
export interface Participant {
  readonly actor: string;
  readonly replica: string;
  readonly lastSeq: number;
  readonly session: ClientSession;
}

/**
 * The room's private checkpoint: the World's authority state (rows, retained
 * transitions, receipts), the provenance of accepted runtime commits, and
 * whatever each provider needs to resume, such as a run's tick and inputs.
 * Viewers get their own snapshot through `join`, never this.
 */
export interface RoomCheckpoint<Run> {
  readonly world: CheckpointBundle;
  readonly provenance: readonly Provenance[];
  readonly runs: readonly Run[];
}

function written(before: Table, candidate: Table, catalog: readonly ComponentDeclaration[]) {
  const from = projectWorld(before);
  const to = projectWorld(candidate);
  if (!from.ok || !to.ok) {
    return null;
  }
  try {
    checkComponentWrites(from.value, to.value, catalog);
    return null;
  } catch (error) {
    if (error instanceof DiagnosticError) {
      return error.message;
    }
    throw error;
  }
}

function validators(catalog: readonly ComponentDeclaration[]): CandidateValidator[] {
  return [
    (candidate) => validateWorldCandidate(candidate),
    (candidate, _changes, before) => written(before, candidate, catalog),
  ];
}

/**
 * A room that holds one World as the Codec authority. It orders edits from
 * editors and runtime sessions alike; it does not run the simulation.
 */
export class WorldRoom {
  private readonly accepted = new Map<string, Provenance>();

  private constructor(
    readonly authority: Authority,
    provenance: readonly Provenance[],
  ) {
    for (const entry of provenance) {
      this.accepted.set(requestKey(entry.request), entry);
    }
  }

  static open(
    documentId: string,
    source: string,
    catalog: readonly ComponentDeclaration[] = [],
  ): WorldRoom {
    const opened = openWorldSource(source);
    if (!opened.ok) {
      throw new DiagnosticError(opened.diagnostics);
    }
    const authority = Authority.create(documentId, "epoch-1", opened.value, {
      schema: worldSchema,
      validators: validators(catalog),
    });
    return new WorldRoom(authority, []);
  }

  static restore<Run>(
    checkpoint: RoomCheckpoint<Run>,
    catalog: readonly ComponentDeclaration[] = [],
  ): WorldRoom {
    const authority = restoreAuthority(checkpoint.world, [], worldSchema, {
      schema: worldSchema,
      validators: validators(catalog),
    });
    return new WorldRoom(authority, checkpoint.provenance);
  }

  get revision(): number {
    return this.authority.getRevision();
  }

  get table(): Table {
    return this.authority.getTable();
  }

  /** The World as it was at a retained revision, for a run that started there. */
  tableAt(revision: number): Table {
    const later = this.authority.transitionsSince(revision);
    if (later === undefined) {
      throw new Error(`Revision ${String(revision)} is no longer retained`);
    }
    return later.reduceRight(
      (table, transition) => applyWorldChanges(table, invertChanges(transition.changes)),
      this.table,
    );
  }

  /** A full participant joining, or rejoining with its saved session. */
  join(participant: Omit<Participant, "session"> & { readonly session?: ClientSession }): Client {
    const since = participant.session?.revision ?? this.revision;
    return joinClient({
      bootstrap: captureBootstrap(this.authority, worldSchemaRef),
      schema: worldSchema,
      transitions: this.authority.transitionsSince(since) ?? [],
      allocator: SequenceAllocator.ephemeral(participant.replica, participant.lastSeq),
      actor: participant.actor,
      ...(participant.session === undefined ? {} : { restore: participant.session }),
    });
  }

  /**
   * Decide a request. A runtime commit passes the tick it read; the room
   * records where an accepted commit came from. A retry of a decided request
   * gets the stored receipt and changes nothing.
   */
  submit(request: RequestEnvelope, actor: string, tick?: number): Decision {
    const decision = this.authority.submit(request, { actor });
    const committed = decision.kind === "decided" ? decision.receipt.committedRevision : undefined;
    if (tick !== undefined && committed !== undefined && !this.accepted.has(requestKey(request))) {
      this.accepted.set(requestKey(request), {
        request: { replica: request.replica, seq: request.seq },
        actor,
        baseRevision: request.baseRevision,
        tick,
        committedRevision: committed,
      });
    }
    return decision;
  }

  /** Bring a client up to date: transitions it has not seen, then its receipt. */
  deliver(client: Client, decision?: Decision): void {
    const seen = client.getStatus().confirmedRevision;
    client.receive(this.authority.transitionsSince(seen) ?? []);
    if (decision?.kind === "decided") {
      client.receive(decision.receipt);
    }
  }

  provenanceOf(request: RequestId): Provenance | undefined {
    return this.accepted.get(requestKey(request));
  }

  /** The private checkpoint, as plain data a store could keep. */
  checkpoint<Run>(runs: readonly Run[], retain: number): RoomCheckpoint<Run> {
    return structuredClone({
      world: exportCheckpoint(this.authority, worldSchemaRef, retain),
      provenance: [...this.accepted.values()],
      runs,
    });
  }
}
