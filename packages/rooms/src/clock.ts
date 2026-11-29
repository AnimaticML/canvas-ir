// The server's clock as seen from one device. Each ping goes out at `sent` on the device's clock, is stamped by the
// server, and comes back at `received`; the server stamped it about halfway, so the offset is the stamp less the
// midpoint. A round trip that took long says little about when the stamp was made, so only the quickest are kept,
// and their median offset taken: two cameras that each know the server's time share one clock.

export interface Sample {
  /** The device's clock when the ping went out, in ms. */
  readonly sent: number;
  /** The server's clock when it answered. */
  readonly server: number;
  /** The device's clock when the answer came back. */
  readonly received: number;
}

export interface Estimate {
  /** Add to the device's clock for the server's. */
  readonly offset: number;
  /** The quickest round trip, in ms: the offset is good to about half of it. */
  readonly roundTrip: number;
}

const median = (values: readonly number[]): number => {
  const sorted = [...values].sort((low, high) => low - high);
  const middle = Math.floor(sorted.length / 2);
  const high = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? high : ((sorted[middle - 1] ?? high) + high) / 2;
};

/** The offset from the quickest quarter of the samples (at least one), or null without samples. */
export const estimate = (samples: readonly Sample[]): Estimate | null => {
  const timed = samples
    .map((sample) => ({
      roundTrip: sample.received - sample.sent,
      offset: sample.server - (sample.sent + sample.received) / 2,
    }))
    .filter((sample) => sample.roundTrip >= 0)
    .sort((first, second) => first.roundTrip - second.roundTrip);
  const quickest = timed.slice(0, Math.max(1, Math.ceil(timed.length / 4)));
  const first = quickest[0];
  if (!first) {
    return null;
  }
  return { offset: median(quickest.map((sample) => sample.offset)), roundTrip: first.roundTrip };
};
