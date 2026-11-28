export const nested = (rows: number[][][]): number[][][] =>
  rows.map((row) => row.map((cells) => cells.map((cell) => cell + 1)));
