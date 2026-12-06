// What a board draws over its drawing, redrawn whole each frame: the hovered and selected things' outlines, the lasso,
// the snap mark and the tooltip, in device pixels so they stay thin at any zoom.
import { applyToPoint } from "canvas-ir";
import type { Matrix2D, Point, Scene } from "canvas-ir";
import type { DrawPart } from "./board-types";
import { palette } from "./theme";
import type { Palette, Theme } from "./theme";

/** Where the overlay is drawn: world to device pixels, canvas pixels per pixel of whoever looks, and the part shown. */
export interface OverlayFrame {
  readonly device: Matrix2D;
  readonly view: number;
  readonly part: DrawPart;
}

/** What the overlay shows. */
export interface OverlayMarks {
  readonly scene: Scene;
  readonly hover: string | null;
  readonly selection: readonly string[];
  readonly lasso: readonly Point[] | null;
  readonly snapMark: { x: number; y: number; kind: string } | null;
  readonly tip: { text: string; x: number; y: number } | null;
  readonly colors: Pick<Palette, "accent" | "hover"> & Partial<Pick<Palette, "panel" | "text">>;
  /** What else draws on it, above the outlines and the lasso and below the snap mark. */
  readonly more: (ctx: CanvasRenderingContext2D) => void;
}

/** Resolves the palette before painting overlays. */
export const overlayColors = (theme: Theme | undefined): OverlayMarks["colors"] =>
  theme?.colors() ?? palette();

interface MarkPaint {
  readonly color: string;
  readonly backing: string;
}

const strokeMark = (ctx: CanvasRenderingContext2D, view: number, paint: MarkPaint) => {
  ctx.strokeStyle = paint.backing;
  ctx.lineWidth = 3.5 * view;
  ctx.stroke();
  ctx.strokeStyle = paint.color;
  ctx.lineWidth = 1.5 * view;
  ctx.stroke();
};

const outline = (
  ctx: CanvasRenderingContext2D,
  frame: OverlayFrame,
  look: {
    box: { x: number; y: number; width: number; height: number };
    dash: number[];
  } & MarkPaint,
) => {
  const { device, view } = frame;
  const { box } = look;
  const from = applyToPoint(device, box.x, box.y);
  const to = applyToPoint(device, box.x + box.width, box.y + box.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.filter = "none";
  ctx.shadowColor = "transparent";
  ctx.setLineDash(look.dash.map((value) => value * view));
  const x = Math.round(from.x) + 0.5;
  const y = Math.round(from.y) + 0.5;
  const width = Math.round(to.x - from.x);
  const height = Math.round(to.y - from.y);
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  strokeMark(ctx, view, look);
};

/** The hovered thing's dashed outline, unless it is selected, and each selected thing's. */
const drawOutlines = (ctx: CanvasRenderingContext2D, frame: OverlayFrame, marks: OverlayMarks) => {
  const each = (id: string, color: string, dash: number[]) => {
    const box = marks.scene.bounds(id);
    if (box) {
      outline(ctx, frame, { box, color, dash, backing: marks.colors.panel ?? "#ffffff" });
    }
  };
  if (marks.hover && !marks.selection.includes(marks.hover)) {
    each(marks.hover, marks.colors.hover, [4, 3]);
  }
  for (const id of marks.selection) {
    each(id, marks.colors.accent, []);
  }
  ctx.setLineDash([]);
};

const drawLasso = (
  ctx: CanvasRenderingContext2D,
  frame: OverlayFrame,
  look: { lasso: readonly Point[] } & MarkPaint,
) => {
  ctx.beginPath();
  for (const point of look.lasso) {
    const at = applyToPoint(frame.device, point.x, point.y);
    ctx.lineTo(at.x, at.y);
  }
  ctx.closePath();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = look.color;
  ctx.fill();
  ctx.globalAlpha = 1;
  strokeMark(ctx, frame.view, look);
};

/** A cross where a snap lands, with the kind of point it landed on. */
const drawSnapMark = (
  ctx: CanvasRenderingContext2D,
  frame: OverlayFrame,
  mark: { x: number; y: number; kind: string } & MarkPaint,
) => {
  const { view } = frame;
  const at = applyToPoint(frame.device, mark.x, mark.y);
  const arm = 6 * view;
  ctx.beginPath();
  ctx.moveTo(at.x - arm, at.y - arm);
  ctx.lineTo(at.x + arm, at.y + arm);
  ctx.moveTo(at.x + arm, at.y - arm);
  ctx.lineTo(at.x - arm, at.y + arm);
  strokeMark(ctx, view, mark);
  ctx.font = `${String(11 * view)}px system-ui, sans-serif`;
  ctx.lineWidth = 3 * view;
  ctx.strokeStyle = mark.backing;
  ctx.strokeText(mark.kind, at.x + arm + 2 * view, at.y - arm);
  ctx.fillStyle = mark.color;
  ctx.fillText(mark.kind, at.x + arm + 2 * view, at.y - arm);
};

/** The tooltip beside the pointer, in CSS pixels. */
const drawTip = (
  ctx: CanvasRenderingContext2D,
  part: DrawPart,
  tip: { text: string; x: number; y: number; panel: string; ink: string },
) => {
  const dpr = part.scale;
  ctx.setTransform(dpr, 0, 0, dpr, -part.x * dpr, -part.y * dpr);
  ctx.font = "12px system-ui, sans-serif";
  const lines = tip.text.split("\n");
  const w = Math.max(...lines.map((text) => ctx.measureText(text).width)) + 16;
  const h = lines.length * 16 + 8;
  ctx.fillStyle = tip.panel;
  ctx.beginPath();
  ctx.roundRect(tip.x, tip.y, w, h, 4);
  ctx.fill();
  ctx.fillStyle = tip.ink;
  ctx.textBaseline = "top";
  lines.forEach((text, i) => {
    ctx.fillText(text, tip.x + 8, tip.y + 5 + i * 16);
  });
};

/** Clears the overlay and draws its marks. */
export const drawOverlay = (
  ctx: CanvasRenderingContext2D,
  frame: OverlayFrame,
  marks: OverlayMarks,
): void => {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  drawOutlines(ctx, frame, marks);
  const panel = marks.colors.panel ?? "#ffffff";
  if (marks.lasso && marks.lasso.length > 1) {
    drawLasso(ctx, frame, { lasso: marks.lasso, color: marks.colors.accent, backing: panel });
  }
  marks.more(ctx);
  if (marks.snapMark) {
    drawSnapMark(ctx, frame, { ...marks.snapMark, color: marks.colors.hover, backing: panel });
  }
  if (marks.tip) {
    drawTip(ctx, frame.part, { ...marks.tip, panel, ink: marks.colors.text ?? "#1d1d1b" });
  }
};
