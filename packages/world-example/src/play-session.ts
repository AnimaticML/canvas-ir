import { projectWorld, worldToSource } from "@canvas-ir/world-document";
import { DecodeError, captureActionGuards } from "ml-collab-codec";
import type { Client, Decision, RequestEnvelope, Table } from "ml-collab-codec";
import { BreakableBoard } from "./breakable";
import { commitBreak } from "./breakable-component";
import { TabletopChallenge } from "./challenges";
import type { Havok } from "./fixed-havok";
import type { Turn } from "./challenges";
import type { Participant, WorldRoom } from "./world-room";

const commitPolicy = "canvas-ir.breakable.commit-break";

/**
 * What a run needs to resume: the World revision it read, the confirmed
 * turns (its inputs), the tick it reached and its client session, including
 * a commit still waiting for a receipt.
 */
export interface RunCheckpoint extends Participant {
  readonly baseRevision: number;
  readonly turns: readonly Turn[];
  readonly ticks: number;
  readonly commitTick?: number;
}

export type CommitResult =
  | { readonly status: "ready"; readonly request: RequestEnvelope }
  | { readonly status: "stale" | "nothing-to-commit" };

interface Start {
  readonly room: WorldRoom;
  readonly actor: string;
  readonly replica: string;
  readonly wasm: Havok;
}

/**
 * One play of the tabletop challenge against a World revision. The room
 * orders document edits; the run steps physics on its own and writes back
 * only through `commit`, one Codec transaction guarded by what it read.
 */
export class PlaySession {
  readonly board: BreakableBoard;

  readonly game: TabletopChallenge;

  private readonly turns: Turn[] = [];

  private commitTick: number | undefined;

  private constructor(
    private readonly start: Start,
    private readonly client: Client,
    private readonly base: { readonly revision: number; readonly table: Table },
  ) {
    this.board = BreakableBoard.open(worldToSource(base.table), start.wasm);
    this.game = new TabletopChallenge(this.board);
  }

  static begin(start: Start): PlaySession {
    const { room } = start;
    const client = room.join({ actor: start.actor, replica: start.replica, lastSeq: 0 });
    const base = { revision: room.revision, table: room.table };
    return new PlaySession(start, client, base);
  }

  /**
   * Resume a run after a restart: rebuild the board from the revision it
   * read and replay its confirmed turns; its session keeps any commit in flight.
   */
  static resume(start: Omit<Start, "actor" | "replica">, run: RunCheckpoint): PlaySession {
    const { room } = start;
    const client = room.join(run);
    const table = room.tableAt(run.baseRevision);
    const session = new PlaySession({ ...start, actor: run.actor, replica: run.replica }, client, {
      revision: run.baseRevision,
      table,
    });
    for (const turn of run.turns) {
      session.play(turn);
    }
    session.commitTick = run.commitTick;
    if (session.board.ticks !== run.ticks) {
      throw new Error(
        `Replay reached tick ${String(session.board.ticks)}, expected ${String(run.ticks)}`,
      );
    }
    return session;
  }

  get world() {
    return this.client.getSnapshot().table;
  }

  play(turn: Turn): void {
    this.game.propose(turn);
    if (this.game.confirm()) {
      this.turns.push(turn);
    }
  }

  /**
   * Keep the passage open in the World. The commit reads the wall's authored
   * parameters at the run's base revision; if an editor changed them
   * meanwhile, the room rejects it as stale.
   */
  commit(wallId: string): CommitResult {
    if (this.board.read().wall.state !== "broken") {
      return { status: "nothing-to-commit" };
    }
    const guards = captureActionGuards(this.base.table, [{ node: wallId, property: "parameters" }]);
    const projected = projectWorld(this.world);
    if (!projected.ok) {
      throw new Error("The session's World does not project");
    }
    try {
      this.client.transact(
        (builder) => {
          commitBreak(builder, projected.value, wallId);
        },
        {
          policy: commitPolicy,
          guards,
        },
      );
    } catch (error) {
      if (error instanceof DecodeError) {
        return { status: "stale" };
      }
      throw error;
    }
    const request = this.client.nextRequest();
    if (!request) {
      return { status: "nothing-to-commit" };
    }
    this.commitTick = this.board.ticks;
    return { status: "ready", request };
  }

  /** Deliver the commit to the room and take in its answer. */
  send(request: RequestEnvelope): Decision {
    const decision = this.start.room.submit(request, this.start.actor, this.commitTick);
    this.start.room.deliver(this.client, decision);
    return decision;
  }

  /** The request in flight again, byte for byte, as after a lost receipt. */
  resend(): RequestEnvelope | undefined {
    return this.client.resend();
  }

  /** Undo the last committed group. Elapsed play is not rolled back. */
  undo(): Decision | undefined {
    this.client.undo();
    const request = this.client.nextRequest();
    if (!request) {
      return undefined;
    }
    const decision = this.start.room.submit(request, this.start.actor);
    this.start.room.deliver(this.client, decision);
    return decision;
  }

  /** Take in edits other participants made. */
  sync(): void {
    this.start.room.deliver(this.client);
  }

  checkpoint(): RunCheckpoint {
    return {
      actor: this.start.actor,
      replica: this.start.replica,
      lastSeq: this.client.options.allocator.last,
      session: this.client.exportSession(),
      baseRevision: this.base.revision,
      turns: [...this.turns],
      ticks: this.board.ticks,
      ...(this.commitTick === undefined ? {} : { commitTick: this.commitTick }),
    };
  }

  dispose(): void {
    this.board.dispose();
  }
}
