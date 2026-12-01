import { finite, nonNegative, positive } from "./time";

export { sourceTime } from "./time";

export type { SourceRange } from "./time";

export interface ClockReading {
  readonly instanceId: string;
  readonly clockId: string;
  readonly seconds: number;
}

export interface ClockOptions {
  readonly parent?: string;
  readonly seconds?: number;
  readonly rate?: number;
  readonly paused?: boolean;
}

interface ChildClock {
  readonly parent: string;
  readonly rate: number;
  seconds: number;
  parentSeconds: number;
  paused: boolean;
}

export type Readiness =
  { readonly status: "ready" } | { readonly status: "pending"; readonly reason: string };

export type Sample<T> =
  | { readonly status: "ready"; readonly clock: ClockReading; readonly value: T }
  | { readonly status: "pending"; readonly clock: ClockReading; readonly reason: string };

export interface SampledProvider<T> {
  readonly readiness?: () => Readiness;
  /** Sampling should not deliver events or advance state. */
  sample(clock: ClockReading): T;
  dispose?(): void;
}

export interface FixedStepProvider {
  readonly hz: number;
  /** Called once for each step. seconds is the end of that step on the root clock. */
  step(clock: ClockReading, deltaSeconds: number): void;
  dispose?(): void;
}

interface Simulation {
  readonly start: number;
  readonly hz: number;
  readonly provider: FixedStepProvider;
  tick: number;
}

interface ScheduledEvent {
  readonly seconds: number;
  readonly deliver: (clock: ClockReading) => void;
}

export type ScheduleResult =
  | { readonly status: "scheduled"; cancel(): boolean }
  | { readonly status: "late"; readonly now: ClockReading };

export class Execution {
  private seconds = 0;

  private deliveriesAtTime = 0;

  private disposed = false;

  private advancing = false;

  private failed = false;

  private readonly clocks = new Map<string, ChildClock>();

  private readonly providers = new Map<string, { dispose?(): void }>();

  private readonly simulations: Simulation[] = [];

  private readonly events = new Set<ScheduledEvent>();

  constructor(
    readonly id: string,
    readonly rootClockId = "world",
  ) {
    if (!id || !rootClockId) {
      throw new Error("Execution and clock IDs must be non-empty");
    }
  }

  private requireActive(): void {
    if (this.disposed) {
      throw new Error("Execution is disposed");
    }
    if (this.failed) {
      throw new Error("Execution stopped after a provider or event failed");
    }
  }

  private child(id: string): ChildClock {
    const clock = this.clocks.get(id);
    if (!clock) {
      throw new Error(`Expected a child clock, got "${id}"`);
    }
    return clock;
  }

  private clockSeconds(id: string): number {
    if (id === this.rootClockId) {
      return this.seconds;
    }
    const clock = this.child(id);
    if (clock.paused) {
      return clock.seconds;
    }
    const seconds =
      clock.seconds + (this.clockSeconds(clock.parent) - clock.parentSeconds) * clock.rate;
    finite(seconds, "child clock time");
    return seconds;
  }

  readClock(id = this.rootClockId): ClockReading {
    this.requireActive();
    return { instanceId: this.id, clockId: id, seconds: this.clockSeconds(id) };
  }

  addClock(id: string, options: ClockOptions = {}): void {
    this.requireActive();
    this.requireNewClock(id);
    const { parent = this.rootClockId, seconds = 0, rate = 1, paused = false } = options;
    finite(seconds, "initial child time");
    positive(rate, "clock rate");
    this.clocks.set(id, {
      parent,
      seconds,
      rate,
      paused,
      parentSeconds: this.clockSeconds(parent),
    });
  }

  private requireNewClock(id: string): void {
    if (!id || id === this.rootClockId || this.clocks.has(id)) {
      throw new Error(`Invalid or duplicate clock "${id}"`);
    }
  }

  setPaused(id: string, paused: boolean): void {
    this.requireActive();
    const clock = this.child(id);
    if (clock.paused === paused) {
      return;
    }
    clock.seconds = this.clockSeconds(id);
    clock.parentSeconds = this.clockSeconds(clock.parent);
    clock.paused = paused;
  }

  /** Repositions a sampled clock. Its descendants follow the new mapping. */
  seekClock(id: string, seconds: number): void {
    this.requireActive();
    finite(seconds, "seek time");
    const clock = this.child(id);
    clock.parentSeconds = this.clockSeconds(clock.parent);
    clock.seconds = seconds;
  }

  private register(id: string, provider: { dispose?(): void }): void {
    this.requireActive();
    if (this.advancing) {
      throw new Error("Register providers between advances");
    }
    if (!id || this.providers.has(id)) {
      throw new Error(`Invalid or duplicate provider "${id}"`);
    }
    this.providers.set(id, provider);
  }

  registerSampler<T>(
    id: string,
    clockId: string,
    provider: SampledProvider<T>,
  ): (seconds?: number) => Sample<T> {
    this.readClock(clockId);
    this.register(id, provider);
    return (seconds) => {
      const current = this.readClock(clockId);
      const clock = seconds === undefined ? current : { ...current, seconds };
      finite(clock.seconds, "sample time");
      const readiness = provider.readiness?.();
      if (readiness?.status === "pending") {
        return { ...readiness, clock };
      }
      return { status: "ready", clock, value: provider.sample(clock) };
    };
  }

  registerSimulation(id: string, provider: FixedStepProvider): void {
    const frequency = provider.hz;
    positive(frequency, "step frequency");
    if (!Number.isFinite(1 / frequency) || this.seconds + 1 / frequency <= this.seconds) {
      throw new RangeError("Step frequency is outside the clock's numeric resolution");
    }
    this.register(id, provider);
    this.simulations.push({ provider, hz: frequency, start: this.seconds, tick: 1 });
  }

  schedule(seconds: number, deliver: ScheduledEvent["deliver"]): ScheduleResult {
    this.requireActive();
    finite(seconds, "event time");
    if (seconds < this.seconds) {
      return { status: "late", now: this.readClock() };
    }
    const event = { seconds, deliver };
    this.events.add(event);
    return { status: "scheduled", cancel: () => this.events.delete(event) };
  }

  /** Process steps and events in chronological order, without dropping simulated time. */
  advanceTo(seconds: number): void {
    this.requireActive();
    finite(seconds, "target time");
    if (seconds < this.seconds) {
      throw new RangeError("Simulation rewind is unsupported");
    }
    if (this.advancing) {
      throw new Error("Execution cannot advance recursively");
    }
    this.advancing = true;
    try {
      this.runUntil(seconds);
    } catch (error) {
      this.failed = true;
      this.events.clear();
      throw error;
    } finally {
      this.advancing = false;
    }
  }

  private nextEvent(limit: number): ScheduledEvent | undefined {
    let event: ScheduledEvent | undefined;
    for (const next of this.events) {
      if (next.seconds <= limit && (!event || next.seconds < event.seconds)) {
        event = next;
      }
    }
    return event;
  }

  private nextStep(limit: number): { simulation: Simulation; time: number } | undefined {
    let step: { simulation: Simulation; time: number } | undefined;
    for (const simulation of this.simulations) {
      const time = simulation.start + simulation.tick / simulation.hz;
      if (time < this.seconds) {
        throw new Error("Fixed step exceeds the clock's numeric resolution");
      }
      if (time <= limit && (!step || time < step.time)) {
        step = { simulation, time };
      }
    }
    return step;
  }

  private moveClock(seconds: number): void {
    if (seconds !== this.seconds) {
      this.seconds = seconds;
      this.deliveriesAtTime = 0;
    }
  }

  private step(simulation: Simulation, time: number): void {
    this.moveClock(time);
    simulation.tick += 1;
    if (simulation.start + simulation.tick / simulation.hz <= time) {
      throw new Error("Fixed step exceeds the clock's numeric resolution");
    }
    simulation.provider.step(this.readClock(), 1 / simulation.hz);
  }

  private runUntil(limit: number): void {
    while (!this.disposed) {
      const event = this.nextEvent(limit);
      const step = this.nextStep(event?.seconds ?? limit);
      if (step) {
        this.step(step.simulation, step.time);
        continue;
      }
      if (!event) {
        this.moveClock(limit);
        return;
      }
      this.deliver(event);
    }
  }

  private deliver(event: ScheduledEvent): void {
    this.moveClock(event.seconds);
    if (++this.deliveriesAtTime > 10_000) {
      throw new Error("Event delivery limit exceeded");
    }
    this.events.delete(event);
    event.deliver(this.readClock());
  }

  /** Process a bounded amount of elapsed wall time and report the discarded remainder. */
  advanceRealtime(elapsed: number, limit = 0.1): number {
    nonNegative(elapsed, "elapsed time");
    positive(limit, "real-time limit");
    const accepted = Math.min(elapsed, limit);
    this.advanceTo(this.seconds + accepted);
    return elapsed - accepted;
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.events.clear();
    this.clocks.clear();
    this.simulations.length = 0;
    const errors: unknown[] = [];
    for (const provider of this.providers.values()) {
      try {
        provider.dispose?.();
      } catch (error) {
        errors.push(error);
      }
    }
    this.providers.clear();
    if (errors.length) {
      throw new AggregateError(errors, "Provider disposal failed");
    }
  }
}
