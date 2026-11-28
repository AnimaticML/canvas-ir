/**
 * The item at `index`, which must be there: a missing one is a bug, so this throws where it happened rather than
 * letting undefined travel on.
 */
export const nth = <T>(list: ArrayLike<T>, index: number): T => {
  const item = list[index];
  if (item === undefined) {
    throw new RangeError(`No item at ${String(index)} of ${String(list.length)}`);
  }
  return item;
};

/** `value`, which must be there: like `nth`, a missing one throws where it was found missing. */
export const present = <T>(value: T | null | undefined, what = "value"): T => {
  if (value === null || value === undefined) {
    throw new Error(`Missing ${what}`);
  }
  return value;
};
