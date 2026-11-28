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
