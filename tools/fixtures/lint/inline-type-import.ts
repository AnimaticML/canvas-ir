import { readFileSync, type Stats } from "node:fs";

export const read = (path: string, stats: Stats): string => (stats.size > 0 ? readFileSync(path, "utf8") : "");
