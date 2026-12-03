import type { MoveTo } from "@canvas-ir/world-example/play";

export interface MoveSelection {
  readonly objectId: string;
  readonly destinationId: string;
}

export function moveIntent(selection: MoveSelection, actionId: string): MoveTo {
  return { kind: "move-to", ...selection, actionId };
}
