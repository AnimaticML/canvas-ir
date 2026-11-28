// A small widget kit drawn with canvas-ir: every button, toggle, slider,
// swatch row, text box and text field is a component drawn from its state,
// mounted on a surface (a card on the board). The only DOM is one hidden
// textarea that takes keyboard and IME input for whichever text field has
// focus; what is typed is drawn on canvas.
import type {
  ComponentHandle,
  ComponentSpec,
  ComponentUi,
  JsonValue,
  RecordingContext,
  RouterEvent,
} from "canvas-ir";
import { checkable, pressable, ranged } from "./behaviours";
import { nth } from "./nth";

/** The page's colors, read from its CSS custom properties so the chrome follows light and dark. */
export interface Palette {
  readonly bg: string;
  readonly panel: string;
  readonly text: string;
  readonly muted: string;
  readonly border: string;
  readonly accent: string;
  readonly hover: string;
}

export const palette = (): Palette => {
  const style = getComputedStyle(document.documentElement);
  const cssVar = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    bg: cssVar("--bg", "#f6f6f4"),
    panel: cssVar("--panel", "#ffffff"),
    text: cssVar("--text", "#1d1d1b"),
    muted: cssVar("--muted", "#6b6b66"),
    border: cssVar("--border", "#dcdcd6"),
    accent: cssVar("--accent", "#2563eb"),
    hover: cssVar("--hover", "#f59e0b"),
  };
};

/**
 * Where a page's colors come from, and when they change: a host passes one to its cards (and its board, for the
 * outlines), so they need not read the page's CSS. `systemTheme` follows the page's custom properties and its light or
 * dark preference; `fixedTheme` never changes.
 */
export interface Theme {
  colors(): Palette;
  /** Calls `listener` when the colors change; returns what stops it. */
  subscribe(listener: () => void): () => void;
}

export const systemTheme = (): Theme => ({
  colors: palette,
  subscribe: (listener) => {
    if (typeof matchMedia === "undefined") {
      return () => {};
    }
    const query = matchMedia("(prefers-color-scheme: dark)");
    query.addEventListener("change", listener);
    return () => {
      query.removeEventListener("change", listener);
    };
  },
});

const LIGHT: Palette = {
  bg: "#f6f6f4",
  panel: "#ffffff",
  text: "#1d1d1b",
  muted: "#6b6b66",
  border: "#dcdcd6",
  accent: "#2563eb",
  hover: "#f59e0b",
};

export const fixedTheme = (colors: Partial<Palette> = {}): Theme => {
  const palette = { ...LIGHT, ...colors };
  return { colors: () => palette, subscribe: () => () => {} };
};

export const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

/** Breaks text into lines that fit `width` at the context's current font; existing line breaks are kept. */
export const wrap = (ctx: RecordingContext, text: string, width: number): string[] => {
  const out: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      const next = line === "" ? word : `${line} ${word}`;
      if (line !== "" && ctx.measureText(next).width > width) {
        out.push(line);
        line = word;
      } else {
        line = next;
      }
    }
    out.push(line);
  }
  return out;
};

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

/**
 * The largest size at which text fits a box, wrapped to its width: a sticky note, a shape's label or a title that
 * grows and shrinks with its box. Leaves the context's font as it found it.
 */
export const fitText = (
  ctx: RecordingContext,
  text: string,
  box: { readonly width: number; readonly height: number },
  options: FitTextOptions = {},
): FittedText => {
  const family = options.font ?? FONT;
  const value = options.lineHeight ?? 1.25;
  const was = ctx.font;
  const at = (size: number): FittedText => {
    ctx.font = `${options.weight ? `${options.weight} ` : ""}${String(size)}px ${family}`;
    const lines = options.wrap === false ? text.split("\n") : wrap(ctx, text, box.width);
    const wide = Math.max(0, ...lines.map((text) => ctx.measureText(text).width));
    return {
      size,
      font: ctx.font,
      lines,
      lineHeight: size * value,
      fits: wide <= box.width && lines.length * size * value <= box.height,
    };
  };
  let low = Math.max(1, Math.floor(options.min ?? 8));
  let high = Math.max(low, Math.floor(options.max ?? 72));
  let best = at(low);
  // Fitting only gets harder as the size grows, so the largest size that fits is found by halving.
  if (best.fits) {
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const t = at(mid);
      if (t.fits) {
        best = t;
        low = mid;
      } else {
        high = mid - 1;
      }
    }
  }
  ctx.font = was;
  return best;
};

/** Draws text at the largest size that fits a box, centred in it (or from its top left with `align: "start"`). */
export const fillFitted = (
  ctx: RecordingContext,
  text: string,
  box: { readonly x: number; readonly y: number; readonly width: number; readonly height: number },
  options: FitTextOptions & { readonly align?: "center" | "start" } = {},
): FittedText => {
  const t = fitText(ctx, text, box, options);
  const center = options.align !== "start";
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

/** What has the keyboard while a field or the text tool is being typed into. */
export interface TextOwner {
  onInput(value: string, caret: number): void;
  /** True when the key was used, so the page's default for it is prevented. */
  onKey(e: KeyboardEvent): boolean;
  onBlur(): void;
}

/**
 * Where typing comes from for text fields and the text tool: a host passes one to its board and cards, with the
 * lifetime it chooses. `TextSink` is the toolkit's; `textSink()` is one shared by everything not given one.
 */
export interface TextInput {
  /** Whether something has the keyboard. */
  readonly active: boolean;
  /** Gives the keyboard to an owner, with `value` to edit, an input method's window opening at `at` (page pixels). */
  take(value: string, at: { x: number; y: number }, owner: TextOwner): void;
  release(): void;
}

/**
 * A hidden textarea that takes typing for the focused text field, so IME,
 * paste, mobile keyboards and selection all work; the field draws its value
 * and caret from it.
 */
export class TextSink implements TextInput {
  readonly element: HTMLTextAreaElement;

  private owner: TextOwner | null = null;

  constructor(parent: HTMLElement = document.body) {
    const t = document.createElement("textarea");
    t.setAttribute("aria-hidden", "true");
    t.tabIndex = -1;
    t.autocapitalize = "off";
    t.spellcheck = false;
    Object.assign(t.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: "1px",
      height: "1px",
      opacity: "0",
      pointerEvents: "none",
      resize: "none",
    });
    parent.append(t);
    t.addEventListener("input", () => this.owner?.onInput(t.value, t.selectionEnd));
    t.addEventListener("select", () => this.owner?.onInput(t.value, t.selectionEnd));
    t.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (this.owner?.onKey(event)) {
        event.preventDefault();
      }
      // Arrows move the caret after this event.
      requestAnimationFrame(() => this.owner?.onInput(t.value, t.selectionEnd));
    });
    t.addEventListener("blur", () => {
      const owner = this.owner;
      this.owner = null;
      owner?.onBlur();
    });
    this.element = t;
  }

  /** Whether a text field has the keyboard. */
  get active(): boolean {
    return this.owner !== null;
  }

  /** Gives the keyboard to a field, placing the textarea at `at` (page pixels) so an IME's window opens there. */
  take(value: string, at: { x: number; y: number }, owner: TextOwner): void {
    const previous = this.owner;
    this.owner = null;
    previous?.onBlur();
    this.element.value = value;
    this.element.style.left = `${String(at.x)}px`;
    this.element.style.top = `${String(at.y)}px`;
    this.owner = owner;
    this.element.focus({ preventScroll: true });
    this.element.setSelectionRange(value.length, value.length);
    owner.onInput(value, value.length);
  }

  release(): void {
    if (this.owner) {
      this.element.blur();
    }
  }

  /** Takes the textarea off the page. */
  dispose(): void {
    this.release();
    this.element.remove();
  }
}

let sink: TextSink | null = null;

export const textSink = (): TextSink => (sink ??= new TextSink());

/**
 * Where widgets live: a card on the board, or anything else that mounts
 * components and can say where its content is. Widgets draw in the surface's
 * content coordinates.
 */
export interface Surface {
  readonly colors: Palette;
  /** Where its fields take typing from; the shared `textSink()` when not given. */
  readonly text?: TextInput;
  /** Mounts a widget; ids are unique within the surface. */
  mount<S>(spec: ComponentSpec<S>): ComponentHandle<S>;
  get<S>(id: string): ComponentHandle<S> | undefined;
  /** Clears the surface and builds its widgets again. */
  rebuild(): void;
  /** Where an event happened, in content coordinates. */
  local(e: RouterEvent): { x: number; y: number };
  /** Where a point in the content is on the page, for the text sink. */
  toPage(x: number, y: number): { x: number; y: number };
}

/** A widget's place on its surface. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

const hitArea = (ctx: RecordingContext, box: Box, fill: string): void => {
  ctx.fillStyle = fill;
  ctx.fillRect(box.x, box.y, box.w, box.h);
};

/** Static drawing: a heading, a hint, a rule. It takes no events. */
export const label = (id: string, draw: (c: RecordingContext) => void): ComponentSpec<null> => ({
  id,
  state: null,
  draw: (ctx) => {
    draw(ctx);
  },
});

export type ButtonLook = "plain" | "primary" | "accent";

/** Measures a button's width for its label. */
export const buttonWidth = (
  ctx: { font: string; measureText(text: string): { width: number } },
  text: string,
): number => {
  ctx.font = `13px ${FONT}`;
  return Math.ceil(ctx.measureText(text).width) + 22;
};

export const button = (options: {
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
}): ComponentSpec<{ active: boolean; text: string }> =>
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
        const k = options.panel.colors;
        const { x, y, w, h } = options.box;
        hitArea(ctx, options.box, k.panel);
        const filled = state.active || options.look === "primary" || options.look === "accent";
        const base = options.look === "accent" ? "#f97316" : k.accent;
        ctx.beginPath();
        ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 6);
        if (filled) {
          ctx.fillStyle = view.pressed
            ? k.text
            : view.hovered && options.look === "accent"
              ? "#ea580c"
              : base;
          ctx.fill();
          if (view.hovered && options.look !== "accent") {
            ctx.globalAlpha = 0.15;
            ctx.fillStyle = "#ffffff";
            ctx.fill();
            ctx.globalAlpha = 1;
          }
        } else {
          if (view.pressed) {
            ctx.fillStyle = k.border;
            ctx.fill();
          }
          ctx.strokeStyle = view.hovered || view.focused ? k.accent : k.border;
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.font = `${options.look === "accent" ? "600 " : ""}13px ${FONT}`;
        ctx.fillStyle = filled ? "#ffffff" : k.text;
        ctx.textBaseline = "middle";
        ctx.textAlign = "center";
        ctx.fillText(state.text, x + w / 2, y + h / 2 + 0.5);
        ctx.textAlign = "start";
      }),
  });

/** A checkbox with its label. */
export const toggle = (options: {
  id: string;
  panel: Surface;
  box: Box;
  text: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** The app's own drawing, in place of the toolkit's look; it flips the same. */
  draw?: (c: RecordingContext, s: { checked: boolean }, ui: ComponentUi) => void;
}): ComponentSpec<{ checked: boolean }> =>
  checkable({
    id: options.id,
    checked: options.checked,
    label: options.text,
    onChange: options.onChange,
    draw:
      options.draw ??
      ((ctx, state, view) => {
        const k = options.panel.colors;
        const { x, y, h } = options.box;
        hitArea(ctx, options.box, k.panel);
        const value = y + h / 2;
        ctx.beginPath();
        ctx.roundRect(x + 0.5, value - 7.5, 15, 15, 3);
        ctx.fillStyle = state.checked ? k.accent : k.panel;
        ctx.fill();
        ctx.strokeStyle = state.checked ? k.accent : view.hovered ? k.accent : k.muted;
        ctx.lineWidth = 1;
        ctx.stroke();
        if (state.checked) {
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(x + 4, value);
          ctx.lineTo(x + 7, value + 3.5);
          ctx.lineTo(x + 12, value - 3.5);
          ctx.stroke();
        }
        ctx.font = `13px ${FONT}`;
        ctx.fillStyle = k.text;
        ctx.textBaseline = "middle";
        ctx.fillText(options.text, x + 23, value + 0.5);
      }),
  });

/** A slider with a label and its value; drag, click or use arrow keys. */
export const slider = (options: {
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
}): ComponentSpec<{ value: number }> => {
  const labelWidth = options.text ? 64 : 0;
  const valueWidth = options.format ? 44 : 0;
  const track = {
    x0: options.box.x + labelWidth + 8,
    x1: options.box.x + options.box.w - valueWidth - 8,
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
        const k = options.panel.colors;
        const valueM = options.box.y + options.box.h / 2;
        hitArea(ctx, options.box, k.panel);
        ctx.font = `13px ${FONT}`;
        ctx.textBaseline = "middle";
        ctx.fillStyle = k.text;
        if (options.text) {
          ctx.fillText(options.text, options.box.x, valueM + 0.5);
        }
        const t = (state.value - options.min) / (options.max - options.min);
        const valueKx = track.x0 + t * (track.x1 - track.x0);
        ctx.lineCap = "round";
        ctx.lineWidth = 4;
        ctx.strokeStyle = k.border;
        ctx.beginPath();
        ctx.moveTo(track.x0, valueM);
        ctx.lineTo(track.x1, valueM);
        ctx.stroke();
        ctx.strokeStyle = k.accent;
        ctx.beginPath();
        ctx.moveTo(track.x0, valueM);
        ctx.lineTo(valueKx, valueM);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(valueKx, valueM, view.pressed || view.hovered ? 8 : 7, 0, Math.PI * 2);
        ctx.fillStyle = k.panel;
        ctx.fill();
        ctx.lineWidth = view.focused ? 2.5 : 1.5;
        ctx.strokeStyle = k.accent;
        ctx.stroke();
        if (options.format) {
          ctx.fillStyle = k.muted;
          ctx.textAlign = "right";
          ctx.fillText(options.format(state.value), options.box.x + options.box.w, valueM + 0.5);
          ctx.textAlign = "start";
        }
      }),
  });
};

/** A row of color swatches to pick from. */
export const swatches = (options: {
  id: string;
  panel: Surface;
  box: Box;
  text: string;
  colors: readonly string[];
  value: string;
  onChange: (color: string) => void;
}): ComponentSpec<{ value: string }> => {
  const size = 18;
  const gap = 5;
  const value = options.box.x + 64;
  const cell = (i: number) => ({
    x: value + i * (size + gap),
    y: options.box.y + (options.box.h - size) / 2,
  });
  return {
    id: options.id,
    state: { value: options.value },
    meta: (state) => ({ role: "radiogroup", label: options.text, value: state.value }),
    cursor: "pointer",
    draw: (ctx, state) => {
      const k = options.panel.colors;
      hitArea(ctx, options.box, k.panel);
      ctx.font = `13px ${FONT}`;
      ctx.textBaseline = "middle";
      ctx.fillStyle = k.text;
      ctx.fillText(options.text, options.box.x, options.box.y + options.box.h / 2 + 0.5);
      options.colors.forEach((color, i) => {
        const point = cell(i);
        ctx.beginPath();
        ctx.roundRect(point.x, point.y, size, size, 4);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = color === state.value ? 2 : 1;
        ctx.strokeStyle = color === state.value ? k.accent : k.border;
        if (color === state.value) {
          ctx.beginPath();
          ctx.roundRect(point.x - 2.5, point.y - 2.5, size + 5, size + 5, 6);
        }
        ctx.stroke();
      });
    },
    on: {
      click: (event, self) => {
        event.stopPropagation();
        const { x } = options.panel.local(event);
        const i = options.colors.findIndex((_unused, i) => {
          const point = cell(i);
          return x >= point.x - gap / 2 && x < point.x + size + gap / 2;
        });
        if (i < 0) {
          return;
        }
        self.setState({ value: nth(options.colors, i) });
        options.onChange(nth(options.colors, i));
      },
    },
  };
};

export interface TextBoxState {
  readonly text: string;
  readonly scroll: number;
}

/** Monospaced or plain text in a box, cut to its width, scrolled by the wheel when longer than it. */
export const textBox = (options: {
  id: string;
  panel: Surface;
  box: Box;
  text: string;
  /** What screen readers call it. */
  label: string;
  mono?: boolean;
  /** Rows that can be clicked: called with the row's index. */
  onRow?: (row: number) => void;
  /** Which row shows as picked. */
  picked?: () => number;
}): ComponentSpec<TextBoxState> => {
  const LINE = options.mono ? 16 : 18;
  const rows = Math.max(1, Math.floor((options.box.h - 12) / LINE));
  return {
    id: options.id,
    state: { text: options.text, scroll: 0 },
    // A fixed label: a box showing the accessibility tree would otherwise change the tree it shows.
    meta: { role: "log", label: options.label },
    ...(options.onRow ? { cursor: "pointer" } : {}),
    draw: (ctx, state) => {
      const k = options.panel.colors;
      const { x, y, w, h } = options.box;
      ctx.beginPath();
      ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 6);
      ctx.fillStyle = k.bg;
      ctx.fill();
      ctx.strokeStyle = k.border;
      ctx.lineWidth = 1;
      ctx.stroke();
      const lines = state.text.split("\n");
      ctx.font = options.mono ? `11.5px ${MONO}` : `13px ${FONT}`;
      ctx.textBaseline = "middle";
      const picked = options.picked?.() ?? -1;
      for (let i = 0; i < rows; i++) {
        const n = state.scroll + i;
        const line = lines[n];
        if (line === undefined) {
          break;
        }
        const value = y + 6 + i * LINE;
        if (n === picked) {
          ctx.fillStyle = k.accent;
          ctx.globalAlpha = 0.15;
          ctx.fillRect(x + 2, value, w - 4, LINE);
          ctx.globalAlpha = 1;
        }
        ctx.fillStyle = k.text;
        ctx.fillText(fit(ctx, line, w - 18), x + 8, value + LINE / 2 + 0.5);
      }
      if (lines.length > rows) {
        // Where the visible rows are in the whole.
        const bar = Math.max(16, ((h - 8) * rows) / lines.length);
        const top = y + 4 + ((h - 8 - bar) * state.scroll) / Math.max(1, lines.length - rows);
        ctx.fillStyle = k.muted;
        ctx.globalAlpha = 0.5;
        ctx.beginPath();
        ctx.roundRect(x + w - 6, top, 3, bar, 1.5);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    },
    on: {
      wheel: (event, self) => {
        const lines = self.state.text.split("\n").length;
        if (lines <= rows) {
          return;
        }
        event.stopPropagation();
        const dy = (event.input as { deltaY?: number }).deltaY ?? 0;
        const scroll = Math.max(
          0,
          Math.min(
            lines - rows,
            self.state.scroll + Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / LINE)),
          ),
        );
        if (scroll !== self.state.scroll) {
          self.setState({ scroll });
        }
      },
      click: (event, self) => {
        if (!options.onRow) {
          return;
        }
        event.stopPropagation();
        const row = Math.floor((options.panel.local(event).y - options.box.y - 6) / LINE);
        if (row >= 0 && row < rows) {
          options.onRow(self.state.scroll + row);
        }
      },
    },
  };
};

/** A one-line text field; typing goes through the hidden textarea and is drawn here, with its caret. */
export const textField = (options: {
  id: string;
  panel: Surface;
  box: Box;
  placeholder: string;
  onChange: (value: string) => void;
  onEnter?: (value: string) => void;
}): ComponentSpec<{ value: string; caret: number; editing: boolean }> => ({
  id: options.id,
  state: { value: "", caret: 0, editing: false },
  meta: (state) => ({ role: "textbox", label: options.placeholder, value: state.value }),
  cursor: "text",
  draw: (ctx, state, view) => {
    const k = options.panel.colors;
    const { x, y, w, h } = options.box;
    ctx.beginPath();
    ctx.roundRect(x + 0.5, y + 0.5, w - 1, h - 1, 6);
    ctx.fillStyle = k.panel;
    ctx.fill();
    ctx.strokeStyle = state.editing ? k.accent : view.hovered ? k.muted : k.border;
    ctx.lineWidth = state.editing ? 1.5 : 1;
    ctx.stroke();
    ctx.font = `13px ${FONT}`;
    ctx.textBaseline = "middle";
    const value = y + h / 2 + 0.5;
    if (state.value === "" && !state.editing) {
      ctx.fillStyle = k.muted;
      ctx.fillText(options.placeholder, x + 8, value);
      return;
    }
    // Keep the caret in view: shift the text left when it runs past the box.
    const before = ctx.measureText(state.value.slice(0, state.caret)).width;
    const shift = Math.max(0, before - (w - 20));
    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 4, y, w - 8, h);
    ctx.clip();
    ctx.fillStyle = k.text;
    ctx.fillText(state.value, x + 8 - shift, value);
    if (state.editing) {
      ctx.fillStyle = k.accent;
      ctx.fillRect(x + 8 - shift + before, y + 6, 1.5, h - 12);
    }
    ctx.restore();
  },
  on: {
    click: (event, self) => {
      event.stopPropagation();
      if (self.state.editing) {
        return;
      }
      (options.panel.text ?? textSink()).take(
        self.state.value,
        options.panel.toPage(options.box.x + 8, options.box.y + options.box.h),
        {
          onInput: (value, caret) => {
            const changed = value !== self.state.value;
            self.setState({ value, caret, editing: true });
            if (changed) {
              options.onChange(value);
            }
          },
          onKey: (k) => {
            if (k.key === "Enter") {
              options.onEnter?.(self.state.value);
              return true;
            }
            if (k.key === "Escape") {
              (options.panel.text ?? textSink()).release();
              return true;
            }
            return false;
          },
          onBlur: () => {
            self.setState({ editing: false });
          },
        },
      );
    },
  },
});

/** A section heading with an optional hint wrapped under it; returns the height it takes. */
export const section = (
  panel: Surface,
  id: string,
  x: number,
  y: number,
  w: number,
  title: string,
  hint?: string,
): { spec: ComponentSpec<null>; height: number } => {
  // Measure the hint on a throwaway canvas: the label draws with the same font.
  const context = new OffscreenCanvas(1, 1).getContext("2d")!;
  context.font = `12px ${FONT}`;
  const lines = hint ? wrapMeasured(context, hint, w) : [];
  const height = 24 + lines.length * 17;
  return {
    height,
    spec: label(id, (ctx) => {
      const k = panel.colors;
      ctx.font = `600 11.5px ${FONT}`;
      ctx.fillStyle = k.muted;
      ctx.textBaseline = "top";
      ctx.fillText(title.toUpperCase(), x, y + 2);
      ctx.font = `12px ${FONT}`;
      lines.forEach((line, i) => {
        ctx.fillText(line, x, y + 24 + i * 17);
      });
    }),
  };
};

const wrapMeasured = (
  ctx: OffscreenCanvasRenderingContext2D,
  text: string,
  width: number,
): string[] => {
  const out: string[] = [];
  let line = "";
  for (const word of text.split(" ")) {
    const next = line === "" ? word : `${line} ${word}`;
    if (line !== "" && ctx.measureText(next).width > width) {
      out.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line) {
    out.push(line);
  }
  return out;
};

export type { JsonValue };
