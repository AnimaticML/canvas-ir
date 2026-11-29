// What a board draws over its drawing, redrawn whole each frame: the hovered and selected things' outlines, the lasso,
// the snap mark and the tooltip, in device pixels so they stay thin at any zoom.
import { applyToPoint } from "canvas-ir";
import type { Matrix2D, Point, Scene } from "canvas-ir";
import type { DrawPart } from "./board-types";
import type { Theme } from "./controls";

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
  readonly colors: { readonly accent: string; readonly hover: string };
  /** What else draws on it, above the outlines and the lasso and below the snap mark. */
  readonly more: (ctx: CanvasRenderingContext2D) => void;
}

/** The outlines' colors: the theme's, or the page's `--accent` and `--hover`. */
export const overlayColors = (theme: Theme | undefined): OverlayMarks["colors"] => {
  const colors = theme?.colors();
  if (colors) {
    return { accent: colors.accent, hover: colors.hover };
  }
  const style = getComputedStyle(document.documentElement);
  return {
    accent: style.getPropertyValue("--accent").trim() || "#2563eb",
    hover: style.getPropertyValue("--hover").trim() || "#94a3b8",
  };
};

const outline = (
  ctx: CanvasRenderingContext2D,
  frame: OverlayFrame,
  look: {
    box: { x: number; y: number; width: number; height: number };
    color: string;
    dash: number[];
  },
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
  ctx.strokeStyle = look.color;
  ctx.lineWidth = 1.5 * view;
  ctx.setLineDash(look.dash.map((value) => value * view));
  ctx.strokeRect(
    Math.round(from.x) + 0.5,
    Math.round(from.y) + 0.5,
    Math.round(to.x - from.x),
    Math.round(to.y - from.y),
  );
};

/** The hovered thing's dashed outline, unless it is selected, and each selected thing's. */
const drawOutlines = (ctx: CanvasRenderingContext2D, frame: OverlayFrame, marks: OverlayMarks) => {
  const each = (id: string, color: string, dash: number[]) => {
    const box = marks.scene.bounds(id);
    if (box) {
      outline(ctx, frame, { box, color, dash });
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
  look: { lasso: readonly Point[]; accent: string },
) => {
  ctx.beginPath();
  for (const point of look.lasso) {
    const at = applyToPoint(frame.device, point.x, point.y);
    ctx.lineTo(at.x, at.y);
  }
  ctx.closePath();
  ctx.globalAlpha = 0.12;
  ctx.fillStyle = look.accent;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.lineWidth = frame.view;
  ctx.stroke();
};

/** A cross where a snap lands, with the kind of point it landed on. */
const drawSnapMark = (
  ctx: CanvasRenderingContext2D,
  frame: OverlayFrame,
  mark: { x: number; y: number; kind: string },
) => {
  const { view } = frame;
  const at = applyToPoint(frame.device, mark.x, mark.y);
  const arm = 6 * view;
  ctx.strokeStyle = "#e11d48";
  ctx.lineWidth = 1.5 * view;
  ctx.beginPath();
  ctx.moveTo(at.x - arm, at.y - arm);
  ctx.lineTo(at.x + arm, at.y + arm);
  ctx.moveTo(at.x + arm, at.y - arm);
  ctx.lineTo(at.x - arm, at.y + arm);
  ctx.stroke();
  ctx.font = `${String(11 * view)}px system-ui, sans-serif`;
  ctx.fillStyle = "#e11d48";
  ctx.fillText(mark.kind, at.x + arm + 2 * view, at.y - arm);
};

/** The tooltip beside the pointer, in CSS pixels. */
const drawTip = (
  ctx: CanvasRenderingContext2D,
  part: DrawPart,
  tip: { text: string; x: number; y: number },
) => {
  const dpr = part.scale;
  ctx.setTransform(dpr, 0, 0, dpr, -part.x * dpr, -part.y * dpr);
  ctx.font = "12px system-ui, sans-serif";
  const lines = tip.text.split("\n");
  const w = Math.max(...lines.map((text) => ctx.measureText(text).width)) + 16;
  const h = lines.length * 16 + 8;
  ctx.fillStyle = "#111827";
  ctx.beginPath();
  ctx.roundRect(tip.x, tip.y, w, h, 4);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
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
  if (marks.lasso && marks.lasso.length > 1) {
    drawLasso(ctx, frame, { lasso: marks.lasso, accent: marks.colors.accent });
  }
  marks.more(ctx);
  if (marks.snapMark) {
    drawSnapMark(ctx, frame, marks.snapMark);
  }
  if (marks.tip) {
    drawTip(ctx, frame.part, marks.tip);
  }
};
