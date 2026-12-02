import { Execution } from "./index";

export type ActionDecision<Reason extends string> =
  { readonly status: "accepted" } | { readonly status: "rejected"; readonly reason: Reason };

export interface TickCommand<Intent> {
  readonly tick: number;
  readonly intent: Intent;
}

interface ActionBackend<State> {
  step(seconds: number): void;
  read(): State;
  dispose(): void;
}

interface SessionOptions<Intent, State, Reason extends string> {
  readonly id: string;
  readonly hz: number;
  readonly backend: ActionBackend<State>;
  readonly apply: (intent: Intent) => ActionDecision<Reason>;
}

export class ActionSession<Intent, State, Reason extends string> {
  private readonly execution: Execution;

  private tick = 0;

  private readonly queued = new Map<number, TickCommand<Intent>[]>();

  private readonly results: { command: TickCommand<Intent>; decision: ActionDecision<Reason> }[] =
    [];

  constructor(private readonly options: SessionOptions<Intent, State, Reason>) {
    this.execution = new Execution(options.id);
    this.execution.registerSimulation("actions", {
      hz: options.hz,
      step: (_clock, delta) => {
        this.step(delta);
      },
      dispose: () => {
        options.backend.dispose();
      },
    });
  }

  submit(command: TickCommand<Intent>) {
    this.execution.readClock();
    if (!Number.isSafeInteger(command.tick) || command.tick < 1) {
      return { status: "rejected", reason: "invalid-tick" } as const;
    }
    if (command.tick <= this.tick) {
      return { status: "rejected", reason: "past-tick" } as const;
    }
    const commands = this.queued.get(command.tick) ?? [];
    commands.push({ ...command });
    this.queued.set(command.tick, commands);
    return { status: "queued", tick: command.tick } as const;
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
    return this.results.slice();
  }

  dispose(): void {
    this.queued.clear();
    this.execution.dispose();
  }

  private step(delta: number): void {
    this.tick += 1;
    const commands = this.queued.get(this.tick) ?? [];
    this.queued.delete(this.tick);
    for (const command of commands) {
      this.results.push({ command, decision: this.options.apply(command.intent) });
    }
    this.options.backend.step(delta);
  }
}
