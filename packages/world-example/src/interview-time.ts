import { sourceTime } from "@canvas-ir/runtime";
import type { WorldSnapshot } from "@canvas-ir/world-document";
import { shotRanges } from "./sequence";
import type { Sequence } from "./sequence";

interface ShotInstant {
  readonly occurrenceId: string;
  readonly parentSeconds: number;
}

/**
 * Whether a shot's parent time maps to the instant the world has reached,
 * using the time ranges the sequence document gives each view.
 */
export function isInterviewInstant(
  cut: { readonly sequence: Sequence; readonly world: WorldSnapshot },
  shot: ShotInstant,
  establishedSeconds: number,
): boolean {
  const range = shotRanges(cut.sequence, cut.world).get(shot.occurrenceId);
  if (!range) {
    throw new Error(`No shot places occurrence "${shot.occurrenceId}"`);
  }
  const { parentSeconds } = shot;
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
