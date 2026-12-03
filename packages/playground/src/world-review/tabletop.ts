import type { Pixel, V3 } from "../ar/geometry";
import type { Marker, PlaneMapping, Vision } from "../ar/vision";
import type { MoveSelection } from "./play-input";

const anchors = new Map<number, V3>([
  [0, [-1, 0, -1]],
  [1, [1, 0, -1]],
  [2, [1, 0, 1]],
  [3, [-1, 0, 1]],
]);

export const pieceMarker = 10;

const freshFor = 250;

const goal = { left: 0.45, right: 0.95, halfDepth: 0.45 };

const goalCorners: V3[] = [
  [goal.left, 0, -goal.halfDepth],
  [goal.right, 0, -goal.halfDepth],
  [goal.right, 0, goal.halfDepth],
  [goal.left, 0, goal.halfDepth],
];

export function frameIsFresh(at: number | undefined, now: number): boolean {
  return at !== undefined && now - at <= freshFor;
}

function center(marker: Marker): Pixel {
  return {
    x: marker.pixels.reduce((sum, point) => sum + point.x, 0) / 4,
    y: marker.pixels.reduce((sum, point) => sum + point.y, 0) / 4,
  };
}

function trackPiece(marker: Marker | undefined, transform: PlaneMapping) {
  if (!marker) {
    return undefined;
  }
  const image = center(marker);
  const position = transform.toPlane(image);
  return position.every(Number.isFinite) ? { image, position } : undefined;
}

/** Calibrate only from the four fixed corner markers; never include the movable piece. */
export function locateTabletop(
  markers: readonly Marker[],
  projection: Pick<Vision, "planeMapping">,
) {
  const byId = new Map(
    markers.filter(({ pixels }) => pixels.length === 4).map((marker) => [marker.id, marker]),
  );
  const pixels: Pixel[] = [];
  for (const id of anchors.keys()) {
    const marker = byId.get(id);
    if (!marker) {
      return undefined;
    }
    pixels.push(center(marker));
  }
  const transform = projection.planeMapping([...anchors.values()], pixels);
  if (!transform) {
    return undefined;
  }
  const outline = goalCorners.map((corner) => transform.toImage(corner));
  if (!outline.every(({ x, y }) => Number.isFinite(x) && Number.isFinite(y))) {
    return undefined;
  }
  return { outline, piece: trackPiece(byId.get(pieceMarker), transform) };
}

export class MarkerMove {
  private seenAt: number | undefined;

  private confirmed = false;

  constructor(private readonly selection: MoveSelection) {}

  observe(position: V3 | undefined, now: number): void {
    this.seenAt = undefined;
    if (!position) {
      return;
    }
    const [x, , z] = position;
    if (x < goal.left || x > goal.right || Math.abs(z) > goal.halfDepth) {
      if (x < 0.35 || x > 1.02 || Math.abs(z) > 0.55) {
        this.confirmed = false;
      }
      return;
    }
    this.seenAt = now;
  }

  get rearmRequired(): boolean {
    return this.confirmed;
  }

  ready(now: number): boolean {
    return !this.confirmed && frameIsFresh(this.seenAt, now);
  }

  confirm(now: number): MoveSelection | undefined {
    if (!this.ready(now)) {
      return undefined;
    }
    this.confirmed = true;
    return { ...this.selection };
  }
}
