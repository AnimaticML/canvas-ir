// Text widgets: a box of lines that scrolls and can pick a row, and a one-line field typed into through the text input.
import type { ComponentHandle, ComponentSpec, ComponentUi, RecordingContext } from "canvas-ir";
import { roundBox } from "./surface";
import type { Box, Surface } from "./surface";
import { fit } from "./text-fit";
import { textSink } from "./text-input";
import type { TextOwner } from "./text-input";
import { FONT, MONO } from "./theme";
import type { Palette } from "./theme";

export interface TextBoxState {
  readonly text: string;
  readonly scroll: number;
}

export interface TextBoxOptions {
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
}

/** How a text box lays out its rows. */
interface Rows {
  readonly line: number;
  readonly count: number;
}

const drawRow = (
  ctx: RecordingContext,
  options: TextBoxOptions,
  row: { text: string; i: number; picked: boolean },
) => {
  const k = options.panel.colors;
  const { x, y, w } = options.box;
  const line = options.mono ? 16 : 18;
  const top = y + 6 + row.i * line;
  if (row.picked) {
    ctx.fillStyle = k.accentFill ?? k.panel;
    ctx.fillRect(x + 2, top, w - 4, line);
    ctx.fillStyle = k.accent;
    ctx.fillRect(x + 2, top, 3, line);
  }
  ctx.fillStyle = row.picked && k.accentFill ? k.accent : k.text;
  ctx.fillText(fit(ctx, row.text, w - 18), x + 8, top + line / 2 + 0.5);
};

/** Where the visible rows are in the whole. */
const drawRowsBar = (
  ctx: RecordingContext,
  box: Box,
  shown: { rows: number; lines: number; scroll: number },
) => {
  const { x, y, w, h } = box;
  const bar = Math.max(16, ((h - 8) * shown.rows) / shown.lines);
  const top = y + 4 + ((h - 8 - bar) * shown.scroll) / Math.max(1, shown.lines - shown.rows);
  ctx.beginPath();
  ctx.roundRect(x + w - 6, top, 3, bar, 1.5);
  ctx.fill();
};

const drawTextBox = (
  ctx: RecordingContext,
  options: TextBoxOptions,
  state: TextBoxState & Rows,
) => {
  const k = options.panel.colors;
  roundBox(ctx, options.box);
  ctx.fillStyle = k.bg;
  ctx.fill();
  ctx.strokeStyle = k.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  const lines = state.text.split("\n");
  ctx.font = options.mono ? `11.5px ${MONO}` : `13px ${FONT}`;
  ctx.textBaseline = "middle";
  const picked = options.picked?.() ?? -1;
  lines.slice(state.scroll, state.scroll + state.count).forEach((text, i) => {
    drawRow(ctx, options, { text, i, picked: state.scroll + i === picked });
  });
  if (lines.length > state.count) {
    ctx.fillStyle = k.muted;
    drawRowsBar(ctx, options.box, { rows: state.count, lines: lines.length, scroll: state.scroll });
  }
};

/** The row a wheel turn scrolls to, within the text's rows. */
const scrolled = (state: TextBoxState, rows: Rows, dy: number): number => {
  const lines = state.text.split("\n").length;
  const step = Math.sign(dy) * Math.max(1, Math.round(Math.abs(dy) / rows.line));
  return Math.max(0, Math.min(lines - rows.count, state.scroll + step));
};

/** Monospaced or plain text in a box, cut to its width, scrolled by the wheel when longer than it. */
export const textBox = (options: TextBoxOptions): ComponentSpec<TextBoxState> => {
  const line = options.mono ? 16 : 18;
  const rows = { line, count: Math.max(1, Math.floor((options.box.h - 12) / line)) };
  return {
    id: options.id,
    state: { text: options.text, scroll: 0 },
    // A fixed label: a box showing the accessibility tree would otherwise change the tree it shows.
    meta: { role: "log", label: options.label },
    ...(options.onRow ? { cursor: "pointer" } : {}),
    draw: (ctx, state) => {
      drawTextBox(ctx, options, { ...state, ...rows });
    },
    on: {
      wheel: (event, self) => {
        if (self.state.text.split("\n").length <= rows.count) {
          return;
        }
        event.stopPropagation();
        const scroll = scrolled(self.state, rows, (event.input as { deltaY?: number }).deltaY ?? 0);
        if (scroll !== self.state.scroll) {
          self.setState({ scroll });
        }
      },
      click: (event, self) => {
        if (!options.onRow) {
          return;
        }
        event.stopPropagation();
        const row = Math.floor((options.panel.local(event).y - options.box.y - 6) / line);
        if (row >= 0 && row < rows.count) {
          options.onRow(self.state.scroll + row);
        }
      },
    },
  };
};

export interface TextFieldOptions {
  id: string;
  panel: Surface;
  box: Box;
  placeholder: string;
  onChange: (value: string) => void;
  onEnter?: (value: string) => void;
}

type FieldState = { value: string; caret: number; editing: boolean };

const outlineOf = (k: Palette, state: FieldState, view: ComponentUi): string => {
  if (state.editing || view.focused) {
    return k.accent;
  }
  return view.hovered ? k.muted : k.border;
};

/** The value and its caret, shifted left when the caret runs past the box so it stays in view. */
const drawValue = (ctx: RecordingContext, options: TextFieldOptions, state: FieldState) => {
  const k = options.panel.colors;
  const { x, y, w, h } = options.box;
  const before = ctx.measureText(state.value.slice(0, state.caret)).width;
  const shift = Math.max(0, before - (w - 20));
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, y, w - 8, h);
  ctx.clip();
  ctx.fillStyle = k.text;
  ctx.fillText(state.value, x + 8 - shift, y + h / 2 + 0.5);
  if (state.editing) {
    ctx.fillStyle = k.accent;
    ctx.fillRect(x + 8 - shift + before, y + 6, 1.5, h - 12);
  }
  ctx.restore();
};

const drawField = (
  ctx: RecordingContext,
  options: TextFieldOptions,
  paint: { state: FieldState; view: ComponentUi },
) => {
  const k = options.panel.colors;
  const { state } = paint;
  roundBox(ctx, options.box);
  ctx.fillStyle = k.panel;
  ctx.fill();
  ctx.strokeStyle = outlineOf(k, state, paint.view);
  ctx.lineWidth = state.editing || paint.view.focused ? 2 : 1;
  ctx.stroke();
  ctx.font = `13px ${FONT}`;
  ctx.textBaseline = "middle";
  if (state.value === "" && !state.editing) {
    ctx.fillStyle = k.muted;
    ctx.fillText(options.placeholder, options.box.x + 8, options.box.y + options.box.h / 2 + 0.5);
    return;
  }
  drawValue(ctx, options, state);
};

/** What has the keyboard while the field is typed into. */
const fieldOwner = (options: TextFieldOptions, self: ComponentHandle<FieldState>): TextOwner => ({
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
    } else if (k.key === "Escape") {
      (options.panel.text ?? textSink()).release();
    }
    return k.key === "Enter" || k.key === "Escape";
  },
  onBlur: () => {
    self.setState({ editing: false });
  },
});

/** A one-line text field; typing goes through the hidden textarea and is drawn here, with its caret. */
export const textField = (options: TextFieldOptions): ComponentSpec<FieldState> => ({
  id: options.id,
  state: { value: "", caret: 0, editing: false },
  meta: (state) => ({ role: "textbox", label: options.placeholder, value: state.value }),
  cursor: "text",
  draw: (ctx, state, view) => {
    drawField(ctx, options, { state, view });
  },
  on: {
    click: (event, self) => {
      event.stopPropagation();
      if (self.state.editing) {
        return;
      }
      const at = options.panel.toPage(options.box.x + 8, options.box.y + options.box.h);
      (options.panel.text ?? textSink()).take(self.state.value, at, fieldOwner(options, self));
    },
  },
});
