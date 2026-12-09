import { applyWorldChanges, openWorldSource, worldSchema } from "@canvas-ir/world-document";
import type { ActionRole } from "@canvas-ir/world-document";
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
import { admission, catalogOf } from "./world-admission";
import type { CatalogInput } from "./world-admission";
import type {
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
  readonly roles: readonly (readonly [string, ActionRole])[];
  readonly runs: readonly Run[];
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
    private readonly roles: Map<string, ActionRole>,
  ) {
    for (const entry of provenance) {
      this.accepted.set(requestKey(entry.request), entry);
    }
  }

  /**
   * Open a room on a World source. `catalog` is what the room has installed;
   * pass a `ComponentCatalog` to install more while the room runs.
   */
  static open(documentId: string, source: string, catalog: CatalogInput = []): WorldRoom {
    const opened = openWorldSource(source);
    if (!opened.ok) {
      throw new DiagnosticError(opened.diagnostics);
    }
    const roles = new Map<string, ActionRole>();
    const options = admission(catalogOf(catalog), (actor) => roles.get(actor) ?? "author");
    return new WorldRoom(Authority.create(documentId, "epoch-1", opened.value, options), [], roles);
  }

  static restore<Run>(checkpoint: RoomCheckpoint<Run>, catalog: CatalogInput = []): WorldRoom {
    const roles = new Map<string, ActionRole>(checkpoint.roles);
    const options = admission(catalogOf(catalog), (actor) => roles.get(actor) ?? "author");
    const authority = restoreAuthority(checkpoint.world, [], worldSchema, options);
    return new WorldRoom(authority, checkpoint.provenance, roles);
  }

  /** Give an actor a role. Actors without one are authors. */
  grant(actor: string, role: ActionRole): void {
    this.roles.set(actor, role);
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
      roles: [...this.roles],
      runs,
    });
  }
}
