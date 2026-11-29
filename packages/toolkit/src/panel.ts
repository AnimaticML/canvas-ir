// A card of controls described as a list: headings, rows of buttons that wrap, swatches, sliders, toggles, text boxes
// and fields. The panel lays them out down the card and keeps them showing the host's values: each control reads its
// value through a function, and `refresh` sets what changed. A toolbar and an inspector are panels.
import type { Card, CardLayer } from "./cards";
import type { TextBoxState } from "./controls";
import { PanelLayout } from "./panel-layout";
import type { PanelButton, PanelItem } from "./panel-layout";

export type { PanelButton, PanelItem } from "./panel-layout";

export interface PanelOptions {
  readonly id: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** How tall the content shows; taller content scrolls. Omitted, the panel is as tall as its content. */
  readonly height?: number;
  /** The controls, read each time the panel is built, so they can depend on the host's state. */
  readonly items: () => readonly PanelItem[];
  readonly onMove?: (x: number, y: number) => void;
}

/** What a control shows from the host's values, by kind; kinds that show nothing of the host's are left out. */
const SHOWN: {
  [K in PanelItem["kind"]]?: (item: Extract<PanelItem, { kind: K }>) => Record<string, unknown>;
} = {
  text: (item) => ({ text: item.text() }),
  button: (item) => ({ text: item.text() }),
  swatches: (item) => ({ value: item.value() }),
  slider: (item) => ({ value: item.value() }),
  toggle: (item) => ({ checked: item.checked() }),
  field: (item) => ({ value: item.value() }),
};

export class Panel {
  readonly card: Card;

  private items: readonly PanelItem[] = [];

  constructor(
    private readonly layer: CardLayer,
    private readonly options: PanelOptions,
  ) {
    this.card = layer.card({
      id: options.id,
      title: options.title,
      x: options.x,
      y: options.y,
      width: options.width,
      ...(options.height !== undefined ? { height: options.height } : {}),
      ...(options.onMove ? { onMove: options.onMove } : {}),
      build: (card, width) => this.build(card, width),
    });
  }

  /** Takes the panel off the board. */
  dispose(): void {
    this.layer.removeCard(this.card);
    this.items = [];
  }

  /** Builds the panel again, as when its list of controls changed. */
  rebuild(): void {
    this.card.rebuild();
  }

  /** Sets what each control shows from the host's values, or only one control's. */
  refresh(id?: string): void {
    for (const item of this.items) {
      if (item.kind === "buttons") {
        this.refreshButtons(item.buttons, id);
      } else if ("id" in item && (id === undefined || id === item.id)) {
        this.refreshItem(item);
      }
    }
  }

  private refreshButtons(buttons: readonly PanelButton[], id: string | undefined): void {
    for (const each of buttons) {
      if (each.active && (id === undefined || id === each.id)) {
        this.card.get<{ active: boolean }>(each.id)?.setState({ active: each.active() });
      }
    }
  }

  private refreshItem(item: PanelItem & { id: string }): void {
    const handle = this.card.get<Record<string, unknown>>(item.id);
    const shown = SHOWN[item.kind] as ((item: PanelItem) => Record<string, unknown>) | undefined;
    // A field being typed in keeps what is typed.
    const editing = (handle?.state as { editing?: boolean } | undefined)?.editing === true;
    if (handle && shown && !(item.kind === "field" && editing)) {
      handle.setState(shown(item));
    }
  }

  /** Shows new text in a text box, keeping its scroll. */
  setText(id: string, text: string): void {
    this.card.get<TextBoxState>(id)?.setState({ text });
  }

  private build(card: Card, width: number): number {
    this.items = this.options.items();
    const layout = new PanelLayout(card, width);
    this.items.forEach((item, i) => {
      layout.place(item, i === 0);
    });
    return layout.height;
  }
}
