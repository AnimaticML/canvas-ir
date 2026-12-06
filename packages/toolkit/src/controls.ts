// A small widget kit drawn with canvas-ir: every button, toggle, slider,
// swatch row, text box and text field is a component drawn from its state,
// mounted on a surface (a card on the board). The only DOM is one hidden
// textarea that takes keyboard and IME input for whichever text field has
// focus; what is typed is drawn on canvas. The kit's other parts live in
// ./theme, ./text-fit, ./text-input, ./surface, ./text-box and ./swatches, and
// are all exported from here too.
import type { ComponentSpec, ComponentUi, JsonValue, RecordingContext } from "canvas-ir";
import { checkable, pressable, ranged } from "./behaviours";
import { hitArea, label, roundBox } from "./surface";
import type { Box, Surface } from "./surface";
import { wrapWords } from "./text-fit";
import { FONT } from "./theme";
import type { Palette } from "./theme";

export * from "./theme";

export * from "./text-fit";

export * from "./text-input";

export * from "./surface";

export * from "./text-box";

export * from "./swatches";

export type ButtonLook = "plain" | "primary" | "accent";

/** Measures a button's width for its label. */
export const buttonWidth = (
  ctx: { font: string; measureText(text: string): { width: number } },
  text: string,
): number => {
  ctx.font = `13px ${FONT}`;
  return Math.ceil(ctx.measureText(text).width) + 22;
};

export interface ButtonOptions {
  id: string;
  panel: Surface;
  box: Box;
  text: string;
  onClick: () => void;
  look?: ButtonLook;
  /** Whether it shows as on, as the current tool does. */
  active?: boolean;
  title?: string;
  /** The app's own drawing, in place of the toolkit's look; it clicks the same. */
  draw?: (c: RecordingContext, s: { active: boolean; text: string }, ui: ComponentUi) => void;
}

const controlWidth = (view: ComponentUi): number => (view.hovered || view.focused ? 2 : 1);

const fillButton = (ctx: RecordingContext, options: ButtonOptions, view: ComponentUi): string => {
  const colors = options.panel.colors;
  const accent = options.look === "accent";
  const ink = accent ? colors.hover : colors.accent;
  const fill = accent ? colors.hoverFill : colors.accentFill;
  const inverted = view.pressed || !fill;
  ctx.fillStyle = inverted ? ink : fill;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = controlWidth(view);
  ctx.stroke();
  return inverted ? (fill ?? "#ffffff") : ink;
};

const outlineButton = (ctx: RecordingContext, colors: Palette, view: ComponentUi): string => {
  if (view.pressed) {
    ctx.fillStyle = colors.accentFill ?? colors.panel;
    ctx.fill();
  }
  ctx.strokeStyle = view.hovered || view.focused ? colors.accent : colors.border;
  ctx.lineWidth = controlWidth(view);
  ctx.stroke();
  return colors.text;
};

const drawButton = (
  ctx: RecordingContext,
  options: ButtonOptions,
  paint: { state: { active: boolean; text: string }; view: ComponentUi },
) => {
  const k = options.panel.colors;
  const { x, y, w, h } = options.box;
  hitArea(ctx, options.box, k.panel);
  const filled = paint.state.active || options.look === "primary" || options.look === "accent";
  roundBox(ctx, options.box);
  const ink = filled ? fillButton(ctx, options, paint.view) : outlineButton(ctx, k, paint.view);
  const emphasized = paint.state.active || options.look === "accent";
  ctx.font = `${emphasized ? "700 " : ""}13px ${FONT}`;
  ctx.fillStyle = ink;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(paint.state.text, x + w / 2, y + h / 2 + 0.5);
  ctx.textAlign = "start";
};

export const button = (options: ButtonOptions): ComponentSpec<{ active: boolean; text: string }> =>
  pressable({
    id: options.id,
    state: { active: options.active ?? false, text: options.text },
    label: (state) => (options.title ? `${state.text}: ${options.title}` : state.text),
    pressed: (state) => state.active,
    onPress: () => {
      options.onClick();
    },
    draw:
      options.draw ??
      ((ctx, state, view) => {
        drawButton(ctx, options, { state, view });
      }),
  });

export interface ToggleOptions {
  id: string;
  panel: Surface;
  box: Box;
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The app's own drawing, in place of the toolkit's look; it flips the same. */
  draw?: (c: RecordingContext, s: { checked: boolean }, ui: ComponentUi) => void;
}

const drawTick = (ctx: RecordingContext, x: number, y: number) => {
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  ctx.moveTo(x + 4, y);
  ctx.lineTo(x + 7, y + 3.5);
  ctx.lineTo(x + 12, y - 3.5);
  ctx.stroke();
};

const drawToggle = (
  ctx: RecordingContext,
  options: ToggleOptions,
  paint: { checked: boolean; view: ComponentUi },
) => {
  const k = options.panel.colors;
  const { x, y, h } = options.box;
  hitArea(ctx, options.box, k.panel);
  const middle = y + h / 2;
  ctx.beginPath();
  ctx.roundRect(x + 0.5, middle - 7.5, 15, 15, 3);
  ctx.fillStyle = paint.checked ? (k.accentFill ?? k.accent) : k.panel;
  ctx.fill();
  const width = controlWidth(paint.view);
  ctx.strokeStyle = paint.checked || width > 1 ? k.accent : k.border;
  ctx.lineWidth = width;
  ctx.stroke();
  if (paint.checked) {
    ctx.strokeStyle = k.accentFill ? k.accent : "#ffffff";
    drawTick(ctx, x, middle);
  }
  ctx.font = `13px ${FONT}`;
  ctx.fillStyle = k.text;
  ctx.textBaseline = "middle";
  ctx.fillText(options.text, x + 23, middle + 0.5);
};

/** A checkbox with its label. */
export const toggle = (options: ToggleOptions): ComponentSpec<{ checked: boolean }> =>
  checkable({
    id: options.id,
    checked: options.checked,
    label: options.text,
    onChange: options.onChange,
    draw:
      options.draw ??
      ((ctx, state, view) => {
        drawToggle(ctx, options, { checked: state.checked, view });
      }),
  });

export interface SliderOptions {
  id: string;
  panel: Surface;
  box: Box;
  text?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  format?: (v: number) => string;
  onChange: (v: number) => void;
  /** The app's own drawing, in place of the toolkit's look; it drags and steps the same, along the same track. */
  draw?: (c: RecordingContext, s: { value: number }, ui: ComponentUi) => void;
}

/** Where the slider's track runs, and the value's knob on it. */
interface Track {
  readonly x0: number;
  readonly x1: number;
  readonly y: number;
}

const drawTrack = (
  ctx: RecordingContext,
  track: Track,
  paint: { knob: number; k: Palette; view: ComponentUi },
) => {
  const { k, view } = paint;
  ctx.lineCap = "round";
  ctx.lineWidth = 4;
  for (const [to, color] of [
    [track.x1, k.border],
    [paint.knob, k.accent],
  ] as const) {
    ctx.strokeStyle = color;
    ctx.beginPath();
    ctx.moveTo(track.x0, track.y);
    ctx.lineTo(to, track.y);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(paint.knob, track.y, view.pressed || view.hovered ? 8 : 7, 0, Math.PI * 2);
  ctx.fillStyle = k.panel;
  ctx.fill();
  ctx.lineWidth = view.focused ? 2.5 : 1.5;
  ctx.strokeStyle = k.accent;
  ctx.stroke();
};

const drawSlider = (
  ctx: RecordingContext,
  options: SliderOptions & { track: Track },
  paint: { value: number; view: ComponentUi },
) => {
  const k = options.panel.colors;
  const { track, box } = options;
  hitArea(ctx, box, k.panel);
  ctx.font = `13px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillStyle = k.text;
  if (options.text) {
    ctx.fillText(options.text, box.x, track.y + 0.5);
  }
  const t = (paint.value - options.min) / (options.max - options.min);
  drawTrack(ctx, track, { knob: track.x0 + t * (track.x1 - track.x0), k, view: paint.view });
  if (options.format) {
    ctx.fillStyle = k.muted;
    ctx.textAlign = "right";
    ctx.fillText(options.format(paint.value), box.x + box.w, track.y + 0.5);
    ctx.textAlign = "start";
  }
};

/** A slider with a label and its value; drag, click or use arrow keys. */
export const slider = (options: SliderOptions): ComponentSpec<{ value: number }> => {
  const { box } = options;
  const track = {
    x0: box.x + (options.text ? 64 : 0) + 8,
    x1: box.x + box.w - (options.format ? 44 : 0) - 8,
    y: box.y + box.h / 2,
  };
  const at = (x: number): number =>
    options.min + ((x - track.x0) / (track.x1 - track.x0)) * (options.max - options.min);
  return ranged({
    id: options.id,
    value: options.value,
    min: options.min,
    max: options.max,
    ...(options.step !== undefined ? { step: options.step } : {}),
    label: options.text ?? options.id,
    valueAt: (event) => at(options.panel.local(event).x),
    onChange: options.onChange,
    draw:
      options.draw ??
      ((ctx, state, view) => {
        drawSlider(ctx, { ...options, track }, { value: state.value, view });
      }),
  });
};

export interface SectionOptions {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly title: string;
  readonly hint?: string | undefined;
}

/** A section heading with an optional hint wrapped under it; returns the height it takes. */
export const section = (
  panel: Surface,
  options: SectionOptions,
): { spec: ComponentSpec<null>; height: number } => {
  const { x, y, hint } = options;
  // Measure the hint on a throwaway canvas: the label draws with the same font.
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (!context) {
    throw new Error("No 2D context to measure the hint with");
  }
  context.font = `12px ${FONT}`;
  const lines = hint ? wrapWords(context, hint, options.w) : [];
  return {
    height: 24 + lines.length * 17,
    spec: label(options.id, (ctx) => {
      ctx.font = `600 11.5px ${FONT}`;
      ctx.fillStyle = panel.colors.muted;
      ctx.textBaseline = "top";
      ctx.fillText(options.title.toUpperCase(), x, y + 2);
      ctx.font = `12px ${FONT}`;
      lines.forEach((line, i) => {
        ctx.fillText(line, x, y + 24 + i * 17);
      });
    }),
  };
};

export type { JsonValue };
