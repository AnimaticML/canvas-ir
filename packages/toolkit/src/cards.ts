// Cards of widgets on the board. They live in a scene of their own, drawn on a
// canvas over the board's with the board's view, so they pan and zoom with
// everything else but stay out of the drawing, its exports and its devtools.
// A card is a group holding its frame (title, background, scrollbar) and its
// widgets; dragging the frame moves the card, and the wheel scrolls a card
// whose content is taller than it, clipping the widgets to what shows.
import {
  AccessibilityLayer,
  Components,
  EventRouter,
  IDENTITY,
  Renderer,
  Scene,
  applyToPoint,
} from "canvas-ir";
import type {
  ComponentHandle,
  ComponentSpec,
  Matrix2D,
  RecordingContextOptions,
  RouterEvent,
} from "canvas-ir";
import { FONT, systemTheme, textSink } from "./controls";
import type { Palette, Surface, TextInput, Theme } from "./controls";
import type { PointerLayer } from "./dom";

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

const TITLE = 38;

const translate = (x: number, y: number): Matrix2D => ({ a: 1, b: 0, c: 0, d: 1, e: x, f: y });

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
export class CardLayer implements PointerLayer {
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
    this.renderer = new Renderer(this.scene, canvas.getContext("2d")!, { lod: false });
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
    this.a11y = new AccessibilityLayer(this.scene, container, {
      onFocus: (id) => {
        options.onFocus();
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
    this.unsubscribe = theme.subscribe(() => {
      this.colors = theme.colors();
      for (const card of this.cards) {
        card.rebuild();
      }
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

export interface CardOptions {
  readonly id: string;
  readonly title: string;
  /** Where the card's top left corner is on the board. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  /** How tall the content shows; taller content scrolls. Omitted, the card is as tall as its content. */
  readonly height?: number;
  /** Mounts the card's widgets, in content coordinates, for its width; returns the height they take. */
  readonly build: (card: Card, width: number) => number;
  /**
   * Called once when a drag of the frame ends, with where the card now is. The card moves itself while dragged, as a
   * window does; a host that keeps card positions in its document commits them here, and puts a card back with `moveTo`.
   */
  readonly onMove?: (x: number, y: number) => void;
}

interface FrameState {
  readonly scroll: number;
  readonly content: number;
  readonly view: number;
}

/** A titled card of widgets on the board: drag its frame to move it, scroll it with the wheel. */
export class Card implements Surface {
  readonly group: string;

  private x: number;

  private y: number;

  private scroll = 0;

  private content = 0;

  private view = 0;

  private readonly children = new Set<string>();

  private readonly frame: ComponentHandle<FrameState>;

  private readonly offWheel: () => void;

  constructor(
    private readonly layer: CardLayer,
    private readonly options: CardOptions,
  ) {
    this.group = `card-${options.id}`;
    this.x = options.x;
    this.y = options.y;
    layer.scene.addGroup({ id: this.group, meta: { role: "group", label: options.title } });
    this.frame = layer.components.mount(this.frameSpec());
    this.offWheel = layer.router.on(this.group, "wheel", (event) => {
      const input = event.input as { deltaY?: number; ctrlKey?: boolean; metaKey?: boolean };
      // A pinch (or Ctrl and the wheel) zooms the board even over a card.
      if (input.ctrlKey || input.metaKey || this.content <= this.view) {
        return;
      }
      event.stopPropagation();
      this.scrollTo(this.scroll + (input.deltaY ?? 0));
    });
    this.rebuild();
  }

  /** Where the card's top left corner is on the board. */
  get position(): { x: number; y: number } {
    return { x: this.x, y: this.y };
  }

  /** Puts the card's top left corner at a point on the board, as when the host undoes a move. */
  moveTo(x: number, y: number): void {
    const dx = x - this.x;
    const dy = y - this.y;
    if (dx === 0 && dy === 0) {
      return;
    }
    this.x = x;
    this.y = y;
    this.layer.components.move(this.group, translate(dx, dy));
    this.layer.render();
  }

  get colors(): Palette {
    return this.layer.colors;
  }

  get text(): TextInput {
    return this.layer.text;
  }

  mount<S>(spec: ComponentSpec<S>): ComponentHandle<S> {
    const id = this.key(spec.id);
    this.children.add(id);
    const draw = spec.draw;
    return this.layer.components.mount({
      ...spec,
      id,
      parent: this.group,
      transform: this.contentTransform(),
      // Clipped to the part of the content that shows, which hit tests follow too.
      draw: (ctx, state, view) => {
        if (this.options.height === undefined) {
          draw(ctx, state, view);
          return;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, this.scroll, this.options.width, this.view);
        ctx.clip();
        draw(ctx, state, view);
        ctx.restore();
      },
    });
  }

  get<S>(id: string): ComponentHandle<S> | undefined {
    return this.layer.components.get<S>(this.key(id));
  }

  rebuild(): void {
    for (const id of this.children) {
      this.layer.components.unmount(id);
    }
    this.children.clear();
    this.view = this.options.height ?? Number.POSITIVE_INFINITY;
    this.content = this.options.build(this, this.options.width);
    if (this.options.height === undefined) {
      this.view = this.content;
    }
    this.scrollTo(this.scroll, true);
  }

  /** Unmounts the card's controls and frame; `CardLayer.removeCard` calls this. */
  dispose(): void {
    for (const id of this.children) {
      this.layer.components.unmount(id);
    }
    this.children.clear();
    this.layer.components.unmount(`${this.group}:frame`);
    this.offWheel();
    if (this.layer.scene.getGroup(this.group)) {
      this.layer.scene.remove(this.group);
    }
  }

  /** Scrolls so content y is at the top of the card, within bounds. */
  scrollTo(y: number, redraw = false): void {
    const next = Math.round(Math.max(0, Math.min(y, this.content - this.view)));
    const dy = next - this.scroll;
    if (dy === 0 && !redraw) {
      return;
    }
    this.scroll = next;
    for (const id of this.children) {
      if (dy !== 0) {
        this.layer.components.move(id, translate(0, -dy));
      }
      // Drawn again for the new clip.
      if (dy !== 0 && this.options.height !== undefined) {
        this.layer.components.get(id)?.redraw();
      }
    }
    this.frame.setState({ scroll: this.scroll, content: this.content, view: this.view });
  }

  local(event: RouterEvent): { x: number; y: number } {
    return { x: event.point.x - this.x, y: event.point.y - this.y - TITLE + this.scroll };
  }

  toPage(x: number, y: number): { x: number; y: number } {
    return this.layer.toPage(this.x + x, this.y + TITLE + y - this.scroll);
  }

  private key(id: string): string {
    return `${this.group}:${id}`;
  }

  private contentTransform(): Matrix2D {
    return translate(this.x, this.y + TITLE - this.scroll);
  }

  private frameSpec(): ComponentSpec<FrameState> {
    const { width, title } = this.options;
    return {
      id: `${this.group}:frame`,
      parent: this.group,
      state: { scroll: 0, content: 0, view: 0 },
      transform: translate(this.x, this.y),
      cursor: (_unused, view) => (view.pressed ? "grabbing" : "grab"),
      draw: (ctx, state) => {
        const k = this.colors;
        const h = TITLE + state.view;
        ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
        ctx.shadowBlur = 18;
        ctx.shadowOffsetY = 4;
        ctx.beginPath();
        ctx.roundRect(0, 0, width, h, 12);
        ctx.fillStyle = k.panel;
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.strokeStyle = k.border;
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.font = `600 13.5px ${FONT}`;
        ctx.fillStyle = k.text;
        ctx.textBaseline = "middle";
        ctx.fillText(title, 14, TITLE / 2 + 1);
        // A grip: the frame is what moves the card.
        ctx.fillStyle = k.muted;
        for (let i = 0; i < 3; i++) {
          for (let j = 0; j < 2; j++) {
            ctx.fillRect(width - 22 + j * 5, TITLE / 2 - 5 + i * 5, 2, 2);
          }
        }
        ctx.fillStyle = k.border;
        ctx.fillRect(0, TITLE - 1, width, 1);
        if (state.content > state.view) {
          // Where the content that shows sits in the whole.
          const track = state.view - 12;
          const bar = Math.max(24, (track * state.view) / state.content);
          const top = TITLE + 6 + ((track - bar) * state.scroll) / (state.content - state.view);
          ctx.globalAlpha = 0.45;
          ctx.fillStyle = k.muted;
          ctx.beginPath();
          ctx.roundRect(width - 6, top, 3, bar, 1.5);
          ctx.fill();
          ctx.globalAlpha = 1;
        }
      },
      on: {
        dragstart: (event) => {
          event.stopPropagation();
        },
        drag: (event) => {
          event.stopPropagation();
          const point = event.delta!;
          this.x += point.x;
          this.y += point.y;
          this.layer.components.move(this.group, translate(point.x, point.y));
          this.layer.render();
        },
        dragend: (event) => {
          event.stopPropagation();
          this.options.onMove?.(this.x, this.y);
        },
      },
    };
  }
}
