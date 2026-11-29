// What a control does, apart from how it looks: a press that clicks, a box that checks, a value dragged along a range.
// Each takes the app's own drawing and gives back a component that handles the pointer, the keys and the accessibility
// mirror the way the stock controls do (`controls.ts`, which are these with the toolkit's look). An app with its own
// look (a round transport button, a knob, a fader) draws it, and gets the same clicks, drags, keys and screen reader
// labels as every other control on the board.
import type {
  ComponentHandle,
  ComponentSpec,
  ComponentUi,
  JsonValue,
  RecordingContext,
  RouterEvent,
} from "canvas-ir";

type Draw<S> = (c: RecordingContext, state: S, ui: ComponentUi) => void;

type Meta = { readonly [key: string]: JsonValue };

const stopHere = (event: RouterEvent): void => {
  event.stopPropagation();
};

const keyOf = (event: RouterEvent): string => (event.input as { key?: string }).key ?? "";

/** Something that clicks: a press released on it, or Enter or Space when it has the focus. */
export const pressable = <S>(options: {
  readonly id: string;
  readonly state: S;
  readonly draw: Draw<S>;
  readonly onPress: (self: ComponentHandle<S>) => void;
  /** What a screen reader calls it. */
  readonly label: string | ((state: S) => string);
  /** Shown as pressed (as the current tool is), read from the state. */
  readonly pressed?: (state: S) => boolean;
  readonly cursor?: string;
}): ComponentSpec<S> => ({
  id: options.id,
  state: options.state,
  meta: (state): Meta => ({
    role: "button",
    label: typeof options.label === "function" ? options.label(state) : options.label,
    ...(options.pressed?.(state) ? { pressed: true } : {}),
  }),
  cursor: options.cursor ?? "pointer",
  draw: options.draw,
  on: {
    click: (event, self) => {
      event.stopPropagation();
      options.onPress(self);
    },
    keydown: (event, self) => {
      const key = keyOf(event);
      if (key === "Enter" || key === " ") {
        options.onPress(self);
      }
    },
  },
});

/** Something on or off: a click or Enter or Space flips it. */
export const checkable = (options: {
  readonly id: string;
  readonly checked: boolean;
  readonly draw: Draw<{ checked: boolean }>;
  readonly onChange: (checked: boolean) => void;
  readonly label: string;
  /** A checkbox (the default) or a switch, for screen readers. */
  readonly role?: "checkbox" | "switch";
  readonly cursor?: string;
}): ComponentSpec<{ checked: boolean }> => {
  const flip = (self: ComponentHandle<{ checked: boolean }>): void => {
    self.setState({ checked: !self.state.checked });
    options.onChange(self.state.checked);
  };
  return {
    id: options.id,
    state: { checked: options.checked },
    meta: (state) => ({
      role: options.role ?? "checkbox",
      label: options.label,
      value: state.checked,
    }),
    cursor: options.cursor ?? "pointer",
    draw: options.draw,
    on: {
      click: (event, self) => {
        event.stopPropagation();
        flip(self);
      },
      keydown: (event, self) => {
        const key = keyOf(event);
        if (key === " " || key === "Enter") {
          flip(self);
        }
      },
    },
  };
};

export interface RangeOptions {
  readonly id: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  /** What the value snaps to; default 1. */
  readonly step?: number;
  /** The value at the point of a press or drag: along a track, round a knob, up a fader. */
  readonly valueAt: (e: RouterEvent) => number;
  /**
   * Whether a drag moves by how far it went (a knob: press anywhere, drag to turn) rather than jumping to where it is
   * (a slider). With `relative`, `valueAt` still gives the value at each point, and the drag adds the change.
   */
  readonly relative?: boolean;
  readonly draw: Draw<{ value: number }>;
  readonly onChange: (value: number) => void;
  readonly label: string;
  /** How much Page Up and Page Down move; default ten steps. */
  readonly page?: number;
  readonly cursor?: string;
}

/**
 * A value in a range: a press sets it (or, `relative`, starts a drag), a drag moves it, the arrows step it, Page Up and
 * Down move it further, Home and End go to the ends.
 */
export const ranged = (options: RangeOptions): ComponentSpec<{ value: number }> => {
  const step = options.step ?? 1;
  const set = rangeSetter(options, step);
  const keyed = keyedValue(options, step);
  // Where a relative drag began: the value then, and the value at the point it began.
  let from: { value: number; at: number } | null = null;
  const dragTo = (event: RouterEvent, self: ComponentHandle<{ value: number }>): void => {
    event.stopPropagation();
    const at = options.valueAt(event);
    set(self, options.relative && from ? from.value + at - from.at : at);
  };
  return {
    id: options.id,
    state: { value: options.value },
    meta: (state) => ({ role: "slider", label: options.label, value: state.value }),
    cursor: options.cursor ?? "pointer",
    draw: options.draw,
    on: {
      down: (event, self) => {
        if (options.relative) {
          event.stopPropagation();
          from = { value: self.state.value, at: options.valueAt(event) };
        } else {
          dragTo(event, self);
        }
      },
      dragstart: stopHere,
      drag: dragTo,
      up: () => {
        from = null;
      },
      keydown: (event, self) => {
        const value = keyed(keyOf(event), self.state.value);
        if (value !== null) {
          set(self, value);
        }
      },
    },
  };
};

/** Sets a ranged value, kept in its range on its steps, and says so when it changed. */
const rangeSetter =
  (options: RangeOptions, step: number) =>
  (self: ComponentHandle<{ value: number }>, amount: number): void => {
    const value = Math.min(
      options.max,
      Math.max(options.min, Math.round((amount - options.min) / step) * step + options.min),
    );
    if (value !== self.state.value) {
      self.setState({ value });
      options.onChange(value);
    }
  };

/** Where a key moves a ranged value: the arrows a step, Page Up and Down a page, Home and End to the ends. */
const keyedValue = (options: RangeOptions, step: number) => {
  const page = options.page ?? step * 10;
  const moves: Readonly<Record<string, (value: number) => number>> = {
    ArrowRight: (value) => value + step,
    ArrowUp: (value) => value + step,
    ArrowLeft: (value) => value - step,
    ArrowDown: (value) => value - step,
    PageUp: (value) => value + page,
    PageDown: (value) => value - page,
    Home: () => options.min,
    End: () => options.max,
  };
  return (key: string, value: number): number | null => moves[key]?.(value) ?? null;
};
