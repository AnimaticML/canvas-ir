import { sourceTime } from "@canvas-ir/runtime";
import type { SourceRange } from "@canvas-ir/runtime";

const shotRanges = new Map<string, SourceRange>([
  ["shot", { parentStart: 0, sourceStart: 0, duration: 2 }],
  ["reverse-shot", { parentStart: 5, sourceStart: 0.5, duration: 2 }],
]);

export function isInterviewInstant(
  occurrenceId: string,
  parentSeconds: number,
  establishedSeconds: number,
): boolean {
  const range = shotRanges.get(occurrenceId);
  if (!range) {
    throw new Error(`Unknown occurrence "${occurrenceId}"`);
  }
  const mapped = sourceTime(range, parentSeconds);
  if (mapped === undefined) {
    return false;
  }
  // The subtraction can lose precision at the scale of the parent clock.
  const parentScale = Math.max(Math.abs(parentSeconds), Math.abs(range.parentStart));
  const sourceScale = Math.max(Math.abs(range.sourceStart), Math.abs(mapped));
  const tolerance = Number.EPSILON * Math.max(parentScale * (range.rate ?? 1), sourceScale);
  return Math.abs(mapped - establishedSeconds) <= tolerance;
}
