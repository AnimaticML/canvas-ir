import type { Point } from "canvas-ir";

export interface WorkPlacement {
  readonly id: string;
  readonly position: Point;
  readonly target: string;
}

export interface ResolvedWork {
  readonly title: string;
  readonly type: string;
  readonly href: string;
}

/** Returns current viewer-visible information, or no work if it is missing or inaccessible. */
export type WorkResolver = (target: string) => ResolvedWork | undefined;

/** The document records a target ID. Its route and display metadata come from the host. */
export function workPlacement(id: string, position: Point, target: unknown): WorkPlacement {
  if (!/^work:[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id)) {
    throw new Error(`Invalid work placement ID ${id}`);
  }
  if (typeof target !== "string" || target.length === 0) {
    throw new Error(`Missing work target for ${id}`);
  }
  const { x, y } = position;
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error(`Invalid position for ${id}`);
  }
  return { id, position: { x, y }, target };
}
