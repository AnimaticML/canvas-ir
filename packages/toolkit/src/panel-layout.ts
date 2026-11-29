// Laying a panel's controls down its card, one after another: headings, rows of buttons that wrap, and controls a
// row each.
import type { ComponentSpec } from "canvas-ir";
import type { Card } from "./cards";
import {
  button,
  buttonWidth,
  section,
  slider,
  swatches,
  textBox,
  textField,
  toggle,
} from "./controls";
import type { Box, ButtonLook } from "./controls";
import { present } from "./nth";

export interface PanelButton {
  readonly id: string;
  readonly text: string;
  readonly onClick: () => void;
  readonly look?: ButtonLook;
  readonly title?: string;
  /** Whether it shows as on, as the current tool does; read on refresh. */
  readonly active?: () => boolean;
}

export type PanelItem =
  /** A heading, with a hint under it. */
  | {
      readonly kind: "section";
      readonly id: string;
      readonly title: string;
      readonly hint?: string;
    }
  /** Buttons left to right, wrapping onto as many rows as they need. */
  | { readonly kind: "buttons"; readonly buttons: readonly PanelButton[] }
  /** One button as wide as the panel; its text is read on refresh. */
  | {
      readonly kind: "button";
      readonly id: string;
      readonly text: () => string;
      readonly onClick: () => void;
      readonly look?: ButtonLook;
    }
  | {
      readonly kind: "swatches";
      readonly id: string;
      readonly text: string;
      readonly colors: readonly string[];
      readonly value: () => string;
      readonly onChange: (color: string) => void;
    }
  | {
      readonly kind: "slider";
      readonly id: string;
      readonly text: string;
      readonly min: number;
      readonly max: number;
      readonly step?: number;
      readonly value: () => number;
      readonly format?: (v: number) => string;
      readonly onChange: (v: number) => void;
    }
  | {
      readonly kind: "toggle";
      readonly id: string;
      readonly text: string;
      readonly checked: () => boolean;
      readonly onChange: (checked: boolean) => void;
    }
  /** A box of text, scrolled when longer than it; its text is read on refresh. */
  | {
      readonly kind: "text";
      readonly id: string;
      readonly label: string;
      readonly height: number;
      readonly text: () => string;
      readonly mono?: boolean;
      readonly onRow?: (row: number) => void;
      readonly picked?: () => number;
    }
  | {
      readonly kind: "field";
      readonly id: string;
      readonly placeholder: string;
      readonly value: () => string;
      readonly onChange: (value: string) => void;
    }
  /** Anything else, given its place. */
  | {
      readonly kind: "custom";
      readonly height: number;
      readonly spec: (box: Box) => ComponentSpec<unknown>;
    }
  /** Space between groups of controls. */
  | { readonly kind: "gap" };

type ItemOf<K extends PanelItem["kind"]> = Extract<PanelItem, { kind: K }>;

const PAD = 14;

const HEIGHT = 28;

const GAP = 6;

/** Where the next control goes, down a card of a given width. */
export class PanelLayout {
  /** How far down the card the next control goes. */
  y = PAD;

  private readonly measure = present(new OffscreenCanvas(1, 1).getContext("2d"), "a 2D context");

  /** The width inside the padding. */
  readonly inner: number;

  constructor(
    readonly card: Card,
    readonly width: number,
  ) {
    this.inner = width - PAD * 2;
  }

  /** Places a control; `first` says whether it is the panel's first, which a heading needs no space above. */
  place(item: PanelItem, first: boolean): void {
    if (item.kind === "section" && !first) {
      this.y += 10;
    }
    const placer = PLACERS[item.kind] as (layout: PanelLayout, item: PanelItem) => void;
    placer(this, item);
  }

  /** The height of everything placed. */
  get height(): number {
    return this.y + PAD - 4;
  }

  /** A full-width row `h` tall, and the space under it. */
  row(h: number): Box {
    const box = { x: PAD, y: this.y, w: this.inner, h };
    this.y += h + 4;
    return box;
  }

  /** Space under what was placed. */
  skip(amount: number): void {
    this.y += amount;
  }

  /** Buttons left to right, wrapping onto as many rows as they need. */
  buttons(buttons: readonly PanelButton[]): void {
    let x = PAD;
    for (const each of buttons) {
      const w = Math.min(this.inner, buttonWidth(this.measure, each.text));
      if (x + w > this.width - PAD && x > PAD) {
        x = PAD;
        this.y += HEIGHT + GAP;
      }
      this.card.mount(
        button({
          id: each.id,
          panel: this.card,
          box: { x, y: this.y, w, h: HEIGHT },
          text: each.text,
          onClick: each.onClick,
          active: each.active?.() ?? false,
          ...(each.look ? { look: each.look } : {}),
          ...(each.title ? { title: each.title } : {}),
        }),
      );
      x += w + GAP;
    }
    this.y += HEIGHT + 8;
  }
}

const placeSection = (layout: PanelLayout, item: ItemOf<"section">): void => {
  const { id, title, hint } = item;
  const state = section(layout.card, { id, x: PAD, y: layout.y, w: layout.inner, title, hint });
  layout.card.mount(state.spec);
  layout.skip(state.height + 8);
};

const placeText = (layout: PanelLayout, item: ItemOf<"text">): void => {
  const box = { x: PAD, y: layout.y, w: layout.inner, h: item.height };
  layout.skip(item.height + 8);
  layout.card.mount(
    textBox({
      id: item.id,
      panel: layout.card,
      box,
      text: item.text(),
      label: item.label,
      mono: item.mono ?? true,
      ...(item.onRow ? { onRow: item.onRow } : {}),
      ...(item.picked ? { picked: item.picked } : {}),
    }),
  );
};

const placeField = (layout: PanelLayout, item: ItemOf<"field">): void => {
  const { card } = layout;
  card.mount(
    textField({
      id: item.id,
      panel: card,
      box: layout.row(HEIGHT),
      placeholder: item.placeholder,
      onChange: item.onChange,
    }),
  );
  const value = item.value();
  if (value) {
    card.get<{ value: string }>(item.id)?.setState({ value });
  }
};

const placeSlider = (layout: PanelLayout, item: ItemOf<"slider">): void => {
  layout.card.mount(
    slider({
      id: item.id,
      panel: layout.card,
      box: layout.row(26),
      text: item.text,
      min: item.min,
      max: item.max,
      value: item.value(),
      onChange: item.onChange,
      ...(item.step !== undefined ? { step: item.step } : {}),
      ...(item.format ? { format: item.format } : {}),
    }),
  );
};

const PLACERS: { [K in PanelItem["kind"]]: (layout: PanelLayout, item: ItemOf<K>) => void } = {
  section: placeSection,
  buttons: (layout, item) => {
    layout.buttons(item.buttons);
  },
  button: (layout, item) => {
    layout.card.mount(
      button({
        id: item.id,
        panel: layout.card,
        box: layout.row(HEIGHT),
        text: item.text(),
        onClick: item.onClick,
        ...(item.look ? { look: item.look } : {}),
      }),
    );
  },
  swatches: (layout, item) => {
    const { id, text, colors, onChange } = item;
    layout.card.mount(
      swatches({
        id,
        panel: layout.card,
        box: layout.row(26),
        text,
        colors,
        value: item.value(),
        onChange,
      }),
    );
  },
  slider: placeSlider,
  toggle: (layout, item) => {
    const { id, text, onChange } = item;
    layout.card.mount(
      toggle({
        id,
        panel: layout.card,
        box: layout.row(26),
        text,
        checked: item.checked(),
        onChange,
      }),
    );
  },
  text: placeText,
  field: placeField,
  custom: (layout, item) => {
    layout.card.mount(item.spec(layout.row(item.height)));
  },
  gap: (layout) => {
    layout.skip(14);
  },
};
