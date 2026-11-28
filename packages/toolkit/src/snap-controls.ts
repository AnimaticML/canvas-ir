// The snapping controls a person sets (grouped kinds they can tell apart) and the settings the board reads from them.
import type { SnapKind } from "canvas-ir";
import type { SnapSettings } from "./board";

/** What the snapping controls set: grouped kinds a person can tell apart. */
export interface SnapControls {
  on: boolean;
  /** In screen pixels. */
  radius: number;
  kinds: Set<"points" | "bounds" | "path">;
  text: boolean;
}

export const snapControls = (): SnapControls => ({
  on: true,
  radius: 8,
  kinds: new Set(["points", "bounds", "path"]),
  text: false,
});

const KIND_GROUPS: Record<"points" | "bounds" | "path", readonly SnapKind[]> = {
  points: ["vertex", "intersection", "center", "midpoint", "extreme", "baseline"],
  bounds: ["bounds"],
  path: ["path"],
};

/** What the board reads from the snapping controls. */
export const snapSettings = (controls: SnapControls): SnapSettings => ({
  on: controls.on,
  radius: controls.radius,
  kinds: [...controls.kinds].flatMap((k) => KIND_GROUPS[k]),
  text: controls.text,
});
