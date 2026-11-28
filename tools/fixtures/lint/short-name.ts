export const total = (values: number[]): number => {
  let s = 0;
  for (const value of values) {
    s += value;
  }
  return s;
};
