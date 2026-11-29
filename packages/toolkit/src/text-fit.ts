// Fitting text to a width or a box: wrapping it into lines, cutting a line with an ellipsis, and finding the largest
// size at which it fits.
import type { RecordingContext } from "canvas-ir";
import { FONT } from "./theme";

/** Anything that measures text at its current font. */
interface Measures {
  measureText(text: string): { width: number };
}

/** Breaks one paragraph into lines that fit `width`; a word longer than the width gets a line of its own. */
export const wrapWords = (ctx: Measures, text: string, width: number): string[] => {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line === "" ? word : `${line} ${word}`;
    const over = line !== "" && ctx.measureText(next).width > width;
    if (over) {
      out.push(line);
    }
    line = over ? word : next;
  }
  out.push(line);
  return out;
};

/** Breaks text into lines that fit `width` at the context's current font; existing line breaks are kept. */
export const wrap = (ctx: RecordingContext, text: string, width: number): string[] =>
  text.split("\n").flatMap((paragraph) => wrapWords(ctx, paragraph, width));

/** Cuts a line to fit `width`, ending it with an ellipsis. */
export const fit = (ctx: RecordingContext, text: string, width: number): string => {
  if (ctx.measureText(text).width <= width) {
    return text;
  }
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= width) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return `${text.slice(0, low)}…`;
};

export interface FitTextOptions {
  /** The font family; default the toolkit's. */
  readonly font?: string;
  /** Its weight or style, written before the size, e.g. "600" or "italic bold". */
  readonly weight?: string;
  /** The sizes to choose between, in pixels; default 8 to 72. */
  readonly min?: number;
  readonly max?: number;
  /** Line height as a multiple of the size; default 1.25. */
  readonly lineHeight?: number;
  /** Wraps the text to the box's width (the default), or keeps it on its lines. */
  readonly wrap?: boolean;
}

export interface FittedText {
  readonly size: number;
  readonly font: string;
  readonly lines: readonly string[];
  readonly lineHeight: number;
  /** False when even the smallest size overflows the box; the lines are then at that size. */
  readonly fits: boolean;
}

/** The box to fit, with how to fit it. */
export type FitBox = FitTextOptions & { readonly width: number; readonly height: number };

/** The largest size from `low` to `high` whose text fits, found by halving: fitting only gets harder as size grows. */
const largest = (low: number, high: number, at: (size: number) => FittedText): FittedText => {
  let best = at(low);
  let [from, to] = [low, high];
  while (best.fits && from < to) {
    const mid = Math.ceil((from + to) / 2);
    const t = at(mid);
    if (t.fits) {
      best = t;
      from = mid;
    } else {
      to = mid - 1;
    }
  }
  return best;
};

/**
 * The largest size at which text fits a box, wrapped to its width: a sticky note, a shape's label or a title that
 * grows and shrinks with its box. Leaves the context's font as it found it.
 */
export const fitText = (ctx: RecordingContext, text: string, box: FitBox): FittedText => {
  const family = box.font ?? FONT;
  const value = box.lineHeight ?? 1.25;
  const weight = box.weight ? `${box.weight} ` : "";
  const was = ctx.font;
  const at = (size: number): FittedText => {
    ctx.font = `${weight}${String(size)}px ${family}`;
    const lines = box.wrap === false ? text.split("\n") : wrap(ctx, text, box.width);
    const wide = Math.max(0, ...lines.map((each) => ctx.measureText(each).width));
    const fits = wide <= box.width && lines.length * size * value <= box.height;
    return { size, font: ctx.font, lines, lineHeight: size * value, fits };
  };
  const low = Math.max(1, Math.floor(box.min ?? 8));
  const best = largest(low, Math.max(low, Math.floor(box.max ?? 72)), at);
  ctx.font = was;
  return best;
};

/** Draws text at the largest size that fits a box, centred in it (or from its top left with `align: "start"`). */
export const fillFitted = (
  ctx: RecordingContext,
  text: string,
  box: FitBox & { readonly x: number; readonly y: number; readonly align?: "center" | "start" },
): FittedText => {
  const t = fitText(ctx, text, box);
  const center = box.align !== "start";
  ctx.save();
  ctx.font = t.font;
  ctx.textAlign = center ? "center" : "left";
  ctx.textBaseline = "middle";
  const top = center ? box.y + (box.height - t.lines.length * t.lineHeight) / 2 : box.y;
  t.lines.forEach((line, i) => {
    ctx.fillText(line, center ? box.x + box.width / 2 : box.x, top + (i + 0.5) * t.lineHeight);
  });
  ctx.restore();
  return t;
};
