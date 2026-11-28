export const deep = (rows: number[][]): number => {
  let found = 0;
  for (const row of rows) {
    for (const cell of row) {
      if (cell > 0) {
        found += cell;
      }
    }
  }
  return found;
};
