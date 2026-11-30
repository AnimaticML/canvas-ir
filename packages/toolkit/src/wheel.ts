import { nth } from "./nth";

/** A wheel delta normalized to CSS pixels. */
export interface WheelDelta {
  readonly deltaX: number;
  readonly deltaY: number;
}

export type WheelSource = "mouse" | "trackpad" | "ambiguous";

const MIN_MOUSE_NOTCH_PX = 50;

function isSmallVerticalDelta(delta: number): boolean {
  const magnitude = Math.abs(delta);
  return magnitude > 0 && magnitude < MIN_MOUSE_NOTCH_PX;
}

/**
 * Estimates the source of one vertical wheel gesture. Call with a batch of
 * samples from the same gesture. A single delta, even a large one, cannot
 * establish a notch size.
 */
export function classifyWheel(samples: readonly WheelDelta[]): WheelSource {
  const vertical: number[] = [];
  for (const { deltaX, deltaY } of samples) {
    if (deltaX !== 0 || isSmallVerticalDelta(deltaY)) {
      return "trackpad";
    }
    if (deltaY !== 0) {
      vertical.push(Math.abs(deltaY));
    }
  }
  if (vertical.length < 3) {
    return "ambiguous";
  }

  return notchSize(vertical) === undefined ? "trackpad" : "mouse";
}

function matchesNotch(delta: number, step: number): boolean {
  const notches = Math.abs(delta) / step;
  const rounded = Math.round(notches);
  return rounded >= 1 && rounded <= 8 && Math.abs(notches - rounded) <= 0.02;
}

function notchSize(vertical: readonly number[]): number | undefined {
  // The smallest observed event may already contain several coalesced notches.
  const smallest = Math.min(...vertical);
  for (let count = 1; count <= 4; count++) {
    const step = smallest / count;
    if (step < MIN_MOUSE_NOTCH_PX) {
      break;
    }
    if (vertical.every((delta) => matchesNotch(delta, step))) {
      return step;
    }
  }
}

export interface WheelSample extends WheelDelta {
  readonly timeStamp: number;
  readonly ctrlKey: boolean;
}

export type WheelAction = "pan" | "zoom";

/** Chooses an action at the start of a burst. Fine unmodified motion switches it to pan. */
export class WheelGesture {
  private previous?: WheelSample;

  private action: WheelAction = "pan";

  private notch: number | undefined;

  private vertical: number[] = [];

  private sawPan = false;

  private isolated: number[] = [];

  constructor(private readonly idleMs = 100) {}

  push(sample: WheelSample): WheelAction {
    if (sample.deltaX === 0 && sample.deltaY === 0) {
      return this.action;
    }
    if (this.startsBurst(sample)) {
      this.startBurst(sample);
    }
    this.previous = sample;
    if (!sample.ctrlKey) {
      this.collect(sample);
    }
    return this.action;
  }

  /** A sample after a pause, or with Control pressed or let go, starts a new burst. */
  private startsBurst(sample: WheelSample): boolean {
    const previous = this.previous;
    return (
      !previous ||
      sample.timeStamp - previous.timeStamp >= this.idleMs ||
      sample.ctrlKey !== previous.ctrlKey
    );
  }

  /** Learns from the burst that ended, then decides the new one: zoom with Control or on a known mouse notch. */
  private startBurst(sample: WheelSample): void {
    if (this.previous && !this.previous.ctrlKey) {
      this.learn();
    }
    this.vertical = [];
    this.sawPan = false;
    const knownNotch =
      sample.deltaX === 0 && this.notch !== undefined && matchesNotch(sample.deltaY, this.notch);
    this.action = sample.ctrlKey || knownNotch ? "zoom" : "pan";
  }

  /** Keeps pan evidence and the first few vertical deltas. */
  private collect(sample: WheelSample): void {
    const fine = isSmallVerticalDelta(sample.deltaY);
    if (fine) {
      this.action = "pan";
    }
    if (fine || sample.deltaX !== 0) {
      this.sawPan = true;
    }
    if (sample.deltaY !== 0 && this.vertical.length < 12) {
      this.vertical.push(Math.abs(sample.deltaY));
    }
  }

  private learn(): void {
    if (this.sawPan) {
      this.isolated = [];
    } else if (this.vertical.length === 1) {
      this.learnIsolated(nth(this.vertical, 0));
    } else {
      this.isolated = [];
      if (this.vertical.length >= 3) {
        this.notch = notchSize(this.vertical) ?? this.notch;
      }
    }
  }

  /** A mouse can deliver isolated clicks separated by more than the idle gap: three alike give its notch. */
  private learnIsolated(delta: number): void {
    this.isolated.push(delta);
    if (this.isolated.length > 3) {
      this.isolated.shift();
    }
    if (this.isolated.length === 3) {
      this.notch = notchSize(this.isolated) ?? this.notch;
    }
  }
}
