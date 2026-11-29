// A seeded random source, so a made-up take or movement is the same each time it's made.

export interface Seeded {
  /** A number from 0 up to 1. */
  next(): number;
  /** A number from the standard normal distribution. */
  gauss(): number;
}

export const random = (seed: number): Seeded => {
  let value = seed >>> 0 || 1;
  const next = (): number => {
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    return (value >>> 0) / 4294967296;
  };
  return {
    next,
    gauss: (): number => Math.sqrt(-2 * Math.log(next() + 1e-12)) * Math.cos(2 * Math.PI * next()),
  };
};
