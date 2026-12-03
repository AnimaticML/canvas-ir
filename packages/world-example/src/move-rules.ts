import type { ActionDecision } from "@canvas-ir/runtime/actions";
import type { WorldEntity, WorldPosition } from "@canvas-ir/world-document";

export interface MoveTo {
  readonly actionId: string;
  readonly kind: "move-to";
  readonly objectId: string;
  readonly destinationId: string;
}

export type Rejection = "not-movable" | "not-a-destination" | "duplicate-action";

interface Motion {
  move(id: string, target: WorldPosition): void;
  stop(id: string): void;
  position(id: string): WorldPosition | undefined;
}

interface ActiveMove {
  readonly intent: MoveTo;
  readonly target: WorldPosition;
  best: number;
  progressTick: number;
}

type TerminalEvent = MoveTo & { readonly tick: number } & (
    | { readonly status: "completed" }
    | { readonly status: "stopped"; readonly reason: "no-progress" | "superseded" }
  );

function distance(position: WorldPosition, target: WorldPosition): number {
  return Math.hypot(
    position.x - target.x,
    position.y - target.y,
    (position.z ?? 0) - (target.z ?? 0),
  );
}

export class MoveRules {
  private readonly seen = new Set<string>();

  private readonly active = new Map<string, ActiveMove>();

  private readonly terminal: TerminalEvent[] = [];

  constructor(
    private readonly entities: ReadonlyMap<string, WorldEntity>,
    private readonly motion: Motion,
  ) {}

  apply(intent: MoveTo, tick: number): ActionDecision<Rejection> {
    if (this.seen.has(intent.actionId)) {
      return { status: "rejected", reason: "duplicate-action" };
    }
    this.seen.add(intent.actionId);
    const position = this.motion.position(intent.objectId);
    if (this.entities.get(intent.objectId)?.kind !== "movable" || !position) {
      return { status: "rejected", reason: "not-movable" };
    }
    const destination = this.entities.get(intent.destinationId);
    if (destination?.kind !== "destination") {
      return { status: "rejected", reason: "not-a-destination" };
    }
    const previous = this.active.get(intent.objectId);
    if (previous) {
      this.finish({ ...previous.intent, tick, status: "stopped", reason: "superseded" });
    }
    const target = destination.worldPosition;
    this.active.set(intent.objectId, {
      intent,
      target,
      best: distance(position, target),
      progressTick: tick,
    });
    this.motion.move(intent.objectId, target);
    return { status: "accepted" };
  }

  afterStep(tick: number): void {
    for (const move of this.active.values()) {
      this.checkProgress(move, tick);
    }
  }

  events(): TerminalEvent[] {
    return this.terminal.map((event) => ({ ...event }));
  }

  private checkProgress(move: ActiveMove, tick: number): void {
    const position = this.motion.position(move.intent.objectId);
    if (!position) {
      return;
    }
    const gap = distance(position, move.target);
    if (gap <= 0.001) {
      this.finish({ ...move.intent, tick, status: "completed" });
      return;
    }
    if (gap < move.best - 0.001) {
      move.best = gap;
      move.progressTick = tick;
    }
    if (tick - move.progressTick >= 30) {
      this.finish({ ...move.intent, tick, status: "stopped", reason: "no-progress" });
    }
  }

  private finish(event: TerminalEvent): void {
    this.motion.stop(event.objectId);
    this.active.delete(event.objectId);
    this.terminal.push(event);
  }
}
