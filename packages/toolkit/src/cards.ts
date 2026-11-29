// Cards of widgets on the board. They live in a scene of their own, drawn on a
// canvas over the board's with the board's view, so they pan and zoom with
// everything else but stay out of the drawing, its exports and its devtools.
// Each card is a `Card`, from ./card.
import {
  AccessibilityLayer,
  Components,
  EventRouter,
  IDENTITY,
  Renderer,
  Scene,
  applyToPoint,
} from "canvas-ir";
import type { Matrix2D, RecordingContextOptions } from "canvas-ir";
import { Card } from "./card";
import type { CardHost, CardOptions } from "./card";
import { systemTheme, textSink } from "./controls";
import type { Palette, TextInput, Theme } from "./controls";
import type { PointerLayer } from "./dom";

export { Card };

export type { CardHost, CardOptions };

type Modifiers = {
  readonly button?: number;
  readonly altKey?: boolean;
  readonly shiftKey?: boolean;
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
};

const input = (point: { x: number; y: number }, modifiers?: Modifiers) => ({
  x: point.x,
  y: point.y,
  button: modifiers?.button ?? 0,
  altKey: !!modifiers?.altKey,
  shiftKey: !!modifiers?.shiftKey,
  ctrlKey: !!modifiers?.ctrlKey,
  metaKey: !!modifiers?.metaKey,
});

export interface LayerOptions {
  readonly recorder: RecordingContextOptions;
  /** Called when the cursor the cards ask for changes. */
  readonly onCursor: (cursor: string | null) => void;
  /** Called when the keyboard should come to the cards, as when Tab reaches one of their controls. */
  readonly onFocus: () => void;
  /** Where the cards' colors come from. Default the page's CSS custom properties and its light or dark preference. */
  readonly theme?: Theme;
  /** Where their text fields take typing from. Default the shared `textSink()`. */
  readonly text?: TextInput;
}

/** The scene, router and renderer the cards share, drawn over the board. */
export class CardLayer implements PointerLayer, CardHost {
  readonly scene = new Scene({ version: 1, ops: [] });

  readonly router: EventRouter;

  readonly components: Components;

  colors: Palette;

  readonly text: TextInput;

  private readonly unsubscribe: () => void;

  private readonly renderer: Renderer;

  private readonly a11y: AccessibilityLayer;

  private readonly cards: Card[] = [];

  private view: Matrix2D = IDENTITY;

  private frame = 0;

  private claimed = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    container: HTMLElement,
    private readonly options: LayerOptions,
  ) {
    const theme = options.theme ?? systemTheme();
    this.colors = theme.colors();
    this.text = options.text ?? textSink();
    this.router = new EventRouter(this.scene, { tolerance: 2 });
    const context = canvas.getContext("2d");
    if (!context) {
      throw new Error("The cards' canvas has no 2D context");
    }
    this.renderer = new Renderer(this.scene, context, { lod: false });
    this.components = new Components(this.scene, this.router, {
      recorder: options.recorder,
      onChange: () => {
        options.onCursor(this.components.cursor);
        this.render();
      },
    });
    // A wheel no card or widget kept goes on to the board, which zooms.
    this.router.on("*", "wheel", () => (this.claimed = false));
    // Screen readers and Tab reach the cards' controls through their own DOM mirror.
    this.a11y = this.mirror(container);
    this.unsubscribe = theme.subscribe(() => {
      this.colors = theme.colors();
      for (const card of this.cards) {
        card.rebuild();
      }
    });
  }

  private mirror(container: HTMLElement): AccessibilityLayer {
    return new AccessibilityLayer(this.scene, container, {
      onFocus: (id) => {
        this.options.onFocus();
        this.router.focusOn(id);
      },
      onActivate: (id) => {
        const box = this.scene.bounds(id);
        if (!box) {
          return;
        }
        const point = applyToPoint(this.view, box.x + box.width / 2, box.y + box.height / 2);
        this.router.pointerDown({ x: point.x, y: point.y, button: 0 });
        this.router.pointerUp({ x: point.x, y: point.y, button: 0 });
      },
    });
  }

  /** Puts a card on the board. */
  card(options: CardOptions): Card {
    const card = new Card(this, options);
    this.cards.push(card);
    return card;
  }

  /** Takes a card off the board, with its controls. */
  removeCard(card: Card): void {
    const i = this.cards.indexOf(card);
    if (i < 0) {
      return;
    }
    this.cards.splice(i, 1);
    card.dispose();
    this.render();
  }

  /** Whether a card is under a point, in CSS pixels over the board. */
  hits(screen: { x: number; y: number }): boolean {
    return this.scene.hitTest(this.router.toWorld(screen)).length > 0;
  }

  // Pointers, in CSS pixels over the board, for `bindGestures({ above: layer })` or a host routing them itself.
  down(point: { x: number; y: number }, modifiers?: Modifiers): void {
    this.router.pointerDown(input(point, modifiers));
  }

  move(point: { x: number; y: number }, modifiers?: Modifiers): void {
    this.router.pointerMove(input(point, modifiers));
  }

  up(point: { x: number; y: number }, modifiers?: Modifiers): void {
    this.router.pointerUp(input(point, modifiers));
  }

  cancel(): void {
    this.router.pointerCancel();
  }

  leave(point: { x: number; y: number }): void {
    this.router.pointerLeave(input(point));
    this.options.onCursor(null);
  }

  /** Sends a wheel to the cards; false when none kept it, so the board can zoom. */
  wheel(input: Parameters<EventRouter["wheel"]>[0]): boolean {
    this.claimed = true;
    this.router.wheel(input);
    return this.claimed;
  }

  /** The board's view: world to CSS pixels, and to the canvas's device pixels. */
  setView(view: Matrix2D, device: Matrix2D): void {
    this.view = view;
    this.router.setView(view);
    this.a11y.setView(view);
    this.renderer.setView(device, this.canvas.width, this.canvas.height);
    // Drawn now, in the board's frame: the canvas was just resized and cleared, and a frame without the cards would flicker.
    if (this.frame) {
      cancelAnimationFrame(this.frame);
    }
    this.frame = 0;
    this.renderer.render();
  }

  /** The world box the cards and everything else on this layer cover. */
  bounds(): { x: number; y: number; width: number; height: number } | null {
    let box: { x: number; y: number; width: number; height: number } | null = null;
    for (const op of this.scene.document.ops) {
      const bounds = this.scene.bounds(op.id);
      if (!bounds) {
        continue;
      }
      if (!box) {
        box = bounds;
      } else {
        const x = Math.min(box.x, bounds.x);
        const y = Math.min(box.y, bounds.y);
        box = {
          x,
          y,
          width: Math.max(box.x + box.width, bounds.x + bounds.width) - x,
          height: Math.max(box.y + box.height, bounds.y + bounds.height) - y,
        };
      }
    }
    return box;
  }

  /** Where a world point is on the page. */
  toPage(x: number, y: number): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    const point = applyToPoint(this.view, x, y);
    return { x: box.left + point.x, y: box.top + point.y };
  }

  /** Takes the cards off the page: their mirror, their drawing and what they listen to. The text input is the host's. */
  dispose(): void {
    if (this.frame) {
      cancelAnimationFrame(this.frame);
    }
    this.frame = 0;
    this.unsubscribe();
    this.a11y.dispose();
    this.renderer.dispose();
    this.cards.length = 0;
  }

  /** Draws what changed, once per frame. */
  render(): void {
    if (this.frame) {
      return;
    }
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render();
    });
  }
}
