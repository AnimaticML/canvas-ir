import type { Pixel, V3 } from "../ar/geometry";
import type { Marker, Vision } from "../ar/vision";
import type { MoveSelection } from "./play-input";

const anchors = new Map<number, V3>([
  [0, [-1, 0, -1]],
  [1, [1, 0, -1]],
  [2, [1, 0, 1]],
  [3, [-1, 0, 1]],
]);

export const pieceMarker = 10;

const freshFor = 250;

function center(marker: Marker): Pixel {
  return {
    x: marker.pixels.reduce((sum, point) => sum + point.x, 0) / 4,
    y: marker.pixels.reduce((sum, point) => sum + point.y, 0) / 4,
  };
}

/** Calibrate only from the four fixed corner markers; never include the movable piece. */
export function locatePiece(
  markers: readonly Marker[],
  projection: Pick<Vision, "plane">,
): V3 | undefined {
  const byId = new Map(
    markers.filter(({ pixels }) => pixels.length === 4).map((marker) => [marker.id, marker]),
  );
  const movable = byId.get(pieceMarker);
  if (!movable) {
    return undefined;
  }
  const pixels: Pixel[] = [];
  for (const id of anchors.keys()) {
    const marker = byId.get(id);
    if (!marker) {
      return undefined;
    }
    pixels.push(center(marker));
  }
  const [result] = projection.plane([...anchors.values()], pixels, [center(movable)]) ?? [];
  return result?.every(Number.isFinite) ? result : undefined;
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
    if (x < 0.45 || x > 0.95 || Math.abs(z) > 0.45) {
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
    return !this.confirmed && this.seenAt !== undefined && now - this.seenAt <= freshFor;
  }

  confirm(now: number): MoveSelection | undefined {
    if (!this.ready(now)) {
      return undefined;
    }
    this.confirmed = true;
    return { ...this.selection };
  }
}
