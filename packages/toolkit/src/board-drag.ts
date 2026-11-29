// Dragging things on a board: the points of theirs that snap, where a drag lands when one of them comes near another
// thing's snap point, and what a lasso picks.
import type { Point, Scene } from "canvas-ir";
import type { SnapSettings } from "./board-types";

/** What is dragged: the ids, the anchor points that snap, and how far it has moved so far. */
export interface Drag {
  readonly ids: string[];
  readonly anchors: Point[];
  moved: Point;
}

/** Bounds points and vertices are what usually lines up; the list is kept short so each move stays cheap. */
export const dragAnchors = (scene: Scene, ids: readonly string[]): Point[] =>
  ids
    .flatMap((id) =>
      scene
        .anchors(id)
        .filter(
          (anchor) => anchor.kind === "bounds" || (anchor.kind === "vertex" && ids.length === 1),
        ),
    )
    .slice(0, 120)
    .map((anchor) => anchor.point);

/** A landing: the move that puts an anchor on a snap point, and the point and its kind. */
interface Landing {
  readonly dx: number;
  readonly dy: number;
  readonly distance: number;
  readonly x: number;
  readonly y: number;
  readonly kind: string;
}

/** How a drag snaps: the settings, the radius in world units, and what not to land on. */
export interface Snapping {
  readonly settings: SnapSettings;
  readonly radius: number;
  readonly exclude: readonly string[];
}

/** Where an anchor moved by `total` would land, if near a snap point. */
const landingOf = (scene: Scene, snapping: Snapping, at: Point): Landing | null => {
  const { settings } = snapping;
  const filter = settings.text ? undefined : (op: { kind: string }) => op.kind !== "text";
  const found = scene.snap(at, {
    radius: snapping.radius,
    kinds: [...settings.kinds],
    exclude: [...snapping.exclude],
    ...(filter ? { filter } : {}),
  });
  return (
    found && {
      dx: found.point.x - at.x,
      dy: found.point.y - at.y,
      distance: found.distance,
      x: found.point.x,
      y: found.point.y,
      kind: found.kind,
    }
  );
};

/** Where a drag by `total` lands: moved so its nearest anchor near a snap point is on it, with the mark to show. */
export const snapDrag = (
  scene: Scene,
  drag: { anchors: readonly Point[]; total: Point },
  snapping: Snapping,
) => {
  const { total } = drag;
  let best: Landing | null = null;
  for (const anchor of drag.anchors) {
    const found = landingOf(scene, snapping, { x: anchor.x + total.x, y: anchor.y + total.y });
    if (found && (!best || found.distance < best.distance)) {
      best = found;
    }
  }
  if (!best) {
    return { target: total, mark: null };
  }
  return {
    target: { x: total.x + best.dx, y: total.y + best.dy },
    mark: { x: best.x, y: best.y, kind: best.kind },
  };
};

/** The outermost thing of every op a lasso touches. */
export const lassoPick = (scene: Scene, lasso: readonly Point[]): string[] => {
  const picked = new Set<string>();
  for (const opId of scene.queryPolygon([...lasso])) {
    picked.add(scene.groupChain(opId).at(-1) ?? opId);
  }
  return [...picked];
};
