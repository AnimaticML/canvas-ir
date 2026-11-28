import { readFileSync } from "node:fs";
import type { Stats } from "node:fs";

export interface Measured {
  readonly size: number;
}

export const sizeOf = (stats: Stats): Measured => ({ size: stats.size });

export const firstLine = (path: string): string => {
  const text = readFileSync(path, "utf8");
  const [line] = text.split("\n");
  if (line === undefined) {
    return "";
  }
  return line;
};
