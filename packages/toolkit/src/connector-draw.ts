// Drawing connectors: the hand-drawn and clean arrows along the path `arrowPath` gives, their ends and words, and the
// ring drawn around one thing.
import type { Point, RecordingContext, Rect } from "canvas-ir";
import { arrowPath, clean } from "./connectors";
import type { ArrowEnd, ArrowEnds, ArrowPath, Connector, ConnectorStyle } from "./connectors";

/** Where an arrow ends and how: the point, the direction it arrives in, its size and color. */
interface EndAt {
  readonly at: Point;
  readonly angle: number;
  readonly size: number;
  readonly color: string;
}

const drawDot = (ctx: RecordingContext, end: EndAt): void => {
  ctx.fillStyle = end.color;
  ctx.beginPath();
  ctx.arc(end.at.x, end.at.y, end.size / 2.5, 0, Math.PI * 2);
  ctx.fill();
};

const drawHead = (ctx: RecordingContext, end: EndAt, filled: boolean): void => {
  const { at, angle, size } = end;
  const spread = filled ? 0.4 : 0.45;
  ctx.beginPath();
  ctx.moveTo(at.x - size * Math.cos(angle - spread), at.y - size * Math.sin(angle - spread));
  ctx.lineTo(at.x, at.y);
  ctx.lineTo(at.x - size * Math.cos(angle + spread), at.y - size * Math.sin(angle + spread));
  if (!filled) {
    ctx.stroke();
    return;
  }
  ctx.closePath();
  ctx.fillStyle = end.color;
  ctx.fill();
};

/** Draws what an arrow ends in. */
const drawEnd = (ctx: RecordingContext, kind: ArrowEnd, end: EndAt): void => {
  if (kind === "none") {
    return;
  }
  ctx.setLineDash([]);
  if (kind === "dot") {
    drawDot(ctx, end);
  } else {
    drawHead(ctx, end, kind === "filled");
  }
};

/** A small random but repeatable wobble, so lines look drawn by hand. */
export const wobble = (seed: number): (() => number) => {
  let value = Math.max(1, Math.floor(seed)) % 2147483647;
  return (): number => {
    value = (value * 16807) % 2147483647;
    return value / 2147483647 - 0.5;
  };
};

const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

type ArrowLook = Pick<Connector, "bend" | "color" | "word" | "seed" | "style">;

/** An arrow being drawn: its ends, its path and how it looks. */
interface Arrow {
  readonly from: Point;
  readonly to: Point;
  readonly path: ArrowPath;
  readonly connector: ArrowLook;
  readonly style: ConnectorStyle;
  readonly isClean: boolean;
  readonly length: number;
}

const strokeCurve = (ctx: RecordingContext, arrow: Arrow, curve: Point): void => {
  const random = wobble(arrow.connector.seed);
  // Wobble scales down on short arrows, so they don't look shaky; a clean arrow has none.
  const amount = arrow.isClean ? 0 : Math.min(1, arrow.length / 300);
  const { from, to } = arrow;
  ctx.moveTo(from.x + random() * 6 * amount, from.y + random() * 6 * amount);
  ctx.quadraticCurveTo(
    curve.x + random() * 20 * amount,
    curve.y + random() * 20 * amount,
    to.x,
    to.y,
  );
};

/** Corners rounded, no more than half the shorter leg beside them. */
const roundCorner = (
  ctx: RecordingContext,
  corner: readonly [Point, Point, Point],
  largest: number,
): void => {
  const [prev, point, next] = corner;
  const radius = Math.min(
    largest,
    Math.hypot(point.x - prev.x, point.y - prev.y) / 2,
    Math.hypot(next.x - point.x, next.y - point.y) / 2,
  );
  if (radius > 0.5) {
    ctx.arcTo(point.x, point.y, next.x, next.y, radius);
  } else {
    ctx.lineTo(point.x, point.y);
  }
};

const strokeCorners = (ctx: RecordingContext, arrow: Arrow): void => {
  const points = arrow.path.points;
  const [first] = points;
  if (first) {
    ctx.moveTo(first.x, first.y);
  }
  for (let i = 1; i + 1 < points.length; i++) {
    const corner = [points[i - 1], points[i], points[i + 1]] as const;
    if (corner[0] && corner[1] && corner[2]) {
      roundCorner(ctx, [corner[0], corner[1], corner[2]], arrow.isClean ? 10 : 18);
    }
  }
  ctx.lineTo(arrow.to.x, arrow.to.y);
};

const strokeLine = (ctx: RecordingContext, arrow: Arrow): number => {
  const width = arrow.style.width ?? (arrow.isClean ? 2 : 7);
  ctx.strokeStyle = arrow.connector.color;
  ctx.lineWidth = width;
  ctx.lineCap = arrow.isClean ? "butt" : "round";
  ctx.lineJoin = "round";
  ctx.setLineDash(arrow.style.dash ? [...arrow.style.dash] : []);
  ctx.beginPath();
  if (arrow.path.curve) {
    strokeCurve(ctx, arrow, arrow.path.curve);
  } else {
    strokeCorners(ctx, arrow);
  }
  ctx.stroke();
  return width;
};

/** A clean arrow's word: on the line, over a pill that hides it. */
const drawLabel = (ctx: RecordingContext, arrow: Arrow, word: string): void => {
  const size = arrow.style.labelSize ?? 13;
  const middle = arrow.path.middle;
  ctx.font = `500 ${String(size)}px ${FONT}`;
  const width = ctx.measureText(word).width;
  ctx.fillStyle = arrow.style.labelBackground ?? "#ffffff";
  ctx.beginPath();
  ctx.roundRect(
    middle.x - width / 2 - 6,
    middle.y - size / 2 - 4,
    width + 12,
    size + 8,
    (size + 8) / 2,
  );
  ctx.fill();
  ctx.fillStyle = arrow.style.labelColor ?? arrow.connector.color;
  ctx.fillText(word, middle.x, middle.y);
};

/**
 * A hand-drawn arrow's word: beside the line on the bow's outer side, far enough that the word's box clears it
 * whichever way the line runs.
 */
const drawWord = (ctx: RecordingContext, arrow: Arrow, word: string): void => {
  const side = arrow.connector.bend < 0 ? -1 : 1;
  ctx.font = `700 italic ${String(arrow.style.labelSize ?? 34)}px ${FONT}`;
  const normalX = (-(arrow.to.y - arrow.from.y) / arrow.length) * side;
  const normalY = ((arrow.to.x - arrow.from.x) / arrow.length) * side;
  const half = ctx.measureText(word).width / 2;
  const offset = 14 + Math.abs(normalX) * half + Math.abs(normalY) * 20;
  ctx.fillStyle = arrow.style.labelColor ?? arrow.connector.color;
  ctx.fillText(
    word,
    arrow.path.middle.x + normalX * offset,
    arrow.path.middle.y + normalY * offset,
  );
};

const drawText = (ctx: RecordingContext, arrow: Arrow, word: string): void => {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (arrow.isClean) {
    drawLabel(ctx, arrow, word);
  } else {
    drawWord(ctx, arrow, word);
  }
  ctx.textAlign = "start";
};

/**
 * Draws an arrow from `from` to `to`, along its path, with its head, its tail and its word. `across` is `route`'s, so a
 * right-angled arrow leaves its ends the way they face.
 */
export const drawArrow = (ctx: RecordingContext, ends: ArrowEnds, connector: ArrowLook): void => {
  const { from, to } = ends;
  const isClean = clean(connector);
  const arrow: Arrow = {
    from,
    to,
    connector,
    isClean,
    style: connector.style ?? {},
    path: arrowPath(ends, connector),
    length: Math.hypot(to.x - from.x, to.y - from.y) || 1,
  };
  const width = strokeLine(ctx, arrow);
  const size = isClean
    ? Math.min(Math.max(10, width * 5), arrow.length / 3)
    : Math.min(34, arrow.length / 3);
  const color = connector.color;
  drawEnd(ctx, arrow.style.head ?? "open", { at: to, angle: arrow.path.headAngle, size, color });
  drawEnd(ctx, arrow.style.tail ?? "none", { at: from, angle: arrow.path.tailAngle, size, color });
  if (connector.word) {
    drawText(ctx, arrow, connector.word);
  }
};

/** Draws a loose loop around a box. */
export const drawRing = (
  ctx: RecordingContext,
  box: Rect,
  connector: Pick<Connector, "color" | "seed" | "style">,
): void => {
  const random = wobble(connector.seed);
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  const radiusX = box.width / 2 + 40;
  const radiusY = box.height / 2 + 40;
  ctx.strokeStyle = connector.color;
  ctx.lineWidth = connector.style?.width ?? 6;
  ctx.lineCap = "round";
  ctx.setLineDash(connector.style?.dash ? [...connector.style.dash] : []);
  ctx.beginPath();
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * 1.12 * Math.PI * 2 - 2.2;
    const k = 1 + random() * 0.03 + i * 0.0015;
    ctx.lineTo(centerX + Math.cos(t) * radiusX * k, centerY + Math.sin(t) * radiusY * k);
  }
  ctx.stroke();
};
