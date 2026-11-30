export interface SourceRange {
  readonly parentStart: number;
  readonly sourceStart: number;
  readonly duration: number;
  readonly rate?: number;
}

/** Maps a half-open parent interval to an independently sampled source time. */
export function sourceTime(range: SourceRange, parentSeconds: number): number | undefined {
  const rate = range.rate ?? 1;
  finite(range.parentStart, "parentStart");
  finite(range.sourceStart, "sourceStart");
  finite(parentSeconds, "parentSeconds");
  positive(rate, "range rate");
  nonNegative(range.duration, "range duration");
  const parentEnd = range.parentStart + range.duration;
  finite(parentEnd, "parentEnd");
  if (parentSeconds < range.parentStart || parentSeconds >= parentEnd) {
    return undefined;
  }
  const seconds = range.sourceStart + (parentSeconds - range.parentStart) * rate;
  finite(seconds, "mapped source time");
  return seconds;
}

export function finite(value: number, name: string): void {
  if (!Number.isFinite(value)) {
    throw new RangeError(`${name} must be finite`);
  }
}

export function nonNegative(value: number, name: string): void {
  finite(value, name);
  if (value < 0) {
    throw new RangeError(`${name} must be non-negative`);
  }
}

export function positive(value: number, name: string): void {
  finite(value, name);
  if (value <= 0) {
    throw new RangeError(`${name} must be positive`);
  }
}
