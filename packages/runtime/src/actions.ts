import { Execution } from "./index";
import { captureIntent } from "./action-data";

export type ActionDecision<Reason extends string> =
  { readonly status: "accepted" } | { readonly status: "rejected"; readonly reason: Reason };

export interface TickCommand<Intent> {
  readonly tick: number;
  readonly intent: Intent;
}

interface ActionBackend<State> {
  step(seconds: number, tick: number): void;
  read(): State;
  dispose(): void;
}

interface SessionOptions<Intent, State, Reason extends string> {
  readonly id: string;
  readonly hz: number;
  readonly backend: ActionBackend<State>;
  readonly apply: (intent: Intent, tick: number) => ActionDecision<Reason>;
}

export class ActionSession<Intent, State, Reason extends string> {
  private readonly execution: Execution;

  private readonly options: SessionOptions<Intent, State, Reason>;

  private tick = 0;

  private disposed = false;

  private readonly queued = new Map<number, TickCommand<Intent>[]>();

  private readonly results: { command: TickCommand<Intent>; decision: ActionDecision<Reason> }[] =
    [];

  constructor(options: SessionOptions<Intent, State, Reason>) {
    this.options = { ...options };
    const { hz: rate, backend } = this.options;
    this.execution = new Execution(options.id);
    this.execution.registerSimulation("actions", {
      hz: rate,
      step: (_clock, delta) => {
        this.step(delta);
      },
      dispose: () => {
        backend.dispose();
      },
    });
  }

  submit(command: TickCommand<Intent>) {
    this.execution.readClock();
    const { tick } = command;
    if (!Number.isSafeInteger(tick) || tick < 1) {
      return { status: "rejected", reason: "invalid-tick" } as const;
    }
    if (tick <= this.tick) {
      return { status: "rejected", reason: "past-tick" } as const;
    }
    const captured = captureIntent(command.intent);
    if (!captured) {
      return { status: "rejected", reason: "invalid-intent" } as const;
    }
    const commands = this.queued.get(tick) ?? [];
    commands.push({ tick, intent: captured.intent });
    this.queued.set(tick, commands);
    return { status: "queued", tick } as const;
  }

  advanceToTick(tick: number): void {
    if (!Number.isSafeInteger(tick) || tick < this.tick) {
      throw new RangeError("Expected a safe integer tick at or after the current tick");
    }
    this.execution.advanceTo(tick / this.options.hz);
  }

  read() {
    return {
      tick: this.tick,
      clock: this.execution.readClock(),
      state: this.options.backend.read(),
    };
  }

  outcomes() {
    return structuredClone(this.results);
  }

  dispose(): void {
    this.disposed = true;
    this.queued.clear();
    this.execution.dispose();
  }

  private step(delta: number): void {
    this.tick += 1;
    const commands = this.queued.get(this.tick) ?? [];
    this.queued.delete(this.tick);
    for (const command of commands) {
      const decision = this.options.apply(structuredClone(command.intent), this.tick);
      const recorded =
        decision.status === "accepted"
          ? { status: decision.status }
          : { status: decision.status, reason: decision.reason };
      this.results.push({ command, decision: recorded });
      if (this.disposed) {
        return;
      }
    }
    this.options.backend.step(delta, this.tick);
  }
}
