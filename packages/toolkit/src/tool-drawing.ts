// What the drawing tools draw: the shapes they record onto the board, and the previews on the overlay while a shape
// is drawn (in device pixels), with the snap mark and the text being typed.
import { applyToPoint, fitCurve, simplifyPolyline, traceCurve } from "canvas-ir";
import type { Matrix2D, Point, RecordingContext } from "canvas-ir";

export interface Style {
  fill: string;
  stroke: string;
  lineWidth: number;
}

/** The overlay a preview draws on: its context, the world-to-device view, and device pixels per CSS pixel. */
export interface Overlay {
  readonly ctx: CanvasRenderingContext2D;
  readonly device: Matrix2D;
  readonly dpr: number;
}

/** A shape's box from one corner to the other. */
export interface Corners {
  readonly from: Point;
  readonly to: Point;
}

/** A pen stroke: freehand points thinned, then fitted with as few curves as stay within about a screen pixel. */
export const penStroke = (points: readonly Point[], pixel: number) => {
  const simple = simplifyPolyline(points, 0.6 * pixel);
  const pieces = fitCurve(simple, 1.2 * pixel, { cornerAngle: 70 });
  return { simple, pieces };
};

export const recordPen = (
  ctx: RecordingContext,
  pieces: ReturnType<typeof fitCurve>,
  style: Style,
): void => {
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style.lineWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  traceCurve(ctx, pieces);
  ctx.stroke();
};

/** The rectangle or ellipse in a box, filled and stroked. */
export const recordShape = (
  ctx: RecordingContext,
  shape: {
    readonly round: boolean;
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  },
  style: Style,
): void => {
  const { x, y, w, h } = shape;
  ctx.fillStyle = style.fill;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style.lineWidth;
  ctx.beginPath();
  if (shape.round) {
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else {
    ctx.rect(x, y, w, h);
  }
  ctx.fill();
  ctx.stroke();
};

export const recordText = (
  ctx: RecordingContext,
  lines: readonly string[],
  at: { world: Point; color: string },
) => {
  ctx.font = "18px system-ui, sans-serif";
  ctx.fillStyle = at.color;
  ctx.textBaseline = "top";
  lines.forEach((line, i) => {
    ctx.fillText(line, at.world.x, at.world.y + i * 24);
  });
};

/** What an arrow's end will hold, outlined. */
export const previewHeld = (
  overlay: Overlay,
  box: { x: number; y: number; width: number; height: number },
) => {
  const { ctx, device, dpr } = overlay;
  const from = applyToPoint(device, box.x, box.y);
  const to = applyToPoint(device, box.x + box.width, box.y + box.height);
  ctx.strokeStyle = "#2563eb";
  ctx.lineWidth = 2 * dpr;
  ctx.setLineDash([]);
  ctx.strokeRect(from.x, from.y, to.x - from.x, to.y - from.y);
};

/** A dashed line between an arrow's ends while it is drawn. */
export const previewArrow = (overlay: Overlay, ends: Corners, color: string) => {
  const { ctx, device, dpr } = overlay;
  const from = applyToPoint(device, ends.from.x, ends.from.y);
  const to = applyToPoint(device, ends.to.x, ends.to.y);
  ctx.strokeStyle = color;
  ctx.lineWidth = 3 * dpr;
  ctx.setLineDash([8 * dpr, 6 * dpr]);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.setLineDash([]);
};

export const previewPen = (overlay: Overlay, points: readonly Point[], style: Style) => {
  const { ctx, device } = overlay;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style.lineWidth * Math.hypot(device.a, device.b);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (const point of points) {
    const at = applyToPoint(device, point.x, point.y);
    ctx.lineTo(at.x, at.y);
  }
  ctx.stroke();
};

export const previewShape = (
  overlay: Overlay,
  shape: Corners & { readonly round: boolean },
  style: Style,
) => {
  const { ctx, device } = overlay;
  const from = applyToPoint(device, shape.from.x, shape.from.y);
  const to = applyToPoint(device, shape.to.x, shape.to.y);
  ctx.fillStyle = style.fill;
  ctx.strokeStyle = style.stroke;
  ctx.lineWidth = style.lineWidth * Math.hypot(device.a, device.b);
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  if (shape.round) {
    const radiusX = Math.abs(to.x - from.x) / 2;
    const radiusY = Math.abs(to.y - from.y) / 2;
    ctx.ellipse((from.x + to.x) / 2, (from.y + to.y) / 2, radiusX, radiusY, 0, 0, Math.PI * 2);
  } else {
    ctx.rect(from.x, from.y, to.x - from.x, to.y - from.y);
  }
  ctx.fill();
  ctx.stroke();
  ctx.globalAlpha = 1;
};

/** Text being typed: where, what so far, and the caret. */
export interface Editor {
  readonly world: Point;
  value: string;
  caret: number;
}

/** The text as it will be drawn, with a caret and a dashed box around it. */
export const previewText = (overlay: Overlay, editor: Editor, color: string) => {
  const { ctx, device, dpr } = overlay;
  const { value, caret } = editor;
  const k = Math.hypot(device.a, device.b);
  const at = applyToPoint(device, editor.world.x, editor.world.y);
  ctx.font = `${String(18 * k)}px system-ui, sans-serif`;
  ctx.textBaseline = "top";
  const lines = value === "" ? [""] : value.split("\n");
  const width = Math.max(160 * k, ...lines.map((text) => ctx.measureText(text).width + 8 * k));
  ctx.setLineDash([4 * dpr, 3 * dpr]);
  ctx.strokeStyle = "#2563eb";
  ctx.lineWidth = dpr;
  ctx.strokeRect(at.x - 4 * k, at.y - 4 * k, width, lines.length * 24 * k + 4 * k);
  ctx.setLineDash([]);
  ctx.fillStyle = value === "" ? "#94a3b8" : color;
  (value === "" ? ["Type, then Enter"] : lines).forEach((line, i) => {
    ctx.fillText(line, at.x, at.y + i * 24 * k);
  });
  const before = value.slice(0, caret).split("\n");
  const caretX = at.x + (value === "" ? 0 : ctx.measureText(before.at(-1) ?? "").width);
  ctx.fillStyle = "#2563eb";
  ctx.fillRect(caretX, at.y + (before.length - 1) * 24 * k, 1.5 * dpr, 20 * k);
};

/** The snap mark: a small red square. */
export const previewMark = (overlay: Overlay, point: Point) => {
  const { ctx, device, dpr } = overlay;
  const at = applyToPoint(device, point.x, point.y);
  const half = 5 * dpr;
  ctx.strokeStyle = "#e11d48";
  ctx.lineWidth = 1.5 * dpr;
  ctx.strokeRect(at.x - half, at.y - half, 2 * half, 2 * half);
};
