// A card of widgets: a group holding its frame (title, background, scrollbar) and its widgets, drawn on a `CardHost`
// such as `CardLayer`. Dragging the frame moves the card, and the wheel scrolls a card whose content is taller than it,
// clipping the widgets to what shows.
import type {
  ComponentHandle,
  ComponentSpec,
  Components,
  EventRouter,
  Matrix2D,
  RouterEvent,
  Scene,
} from "canvas-ir";
import { FONT } from "./controls";
import type { Palette, Surface, TextInput } from "./controls";

/** What a card is drawn on and listens through; `CardLayer` is one. */
export interface CardHost {
  readonly scene: Scene;
  readonly router: EventRouter;
  readonly components: Components;
  readonly colors: Palette;
  readonly text: TextInput;
  /** Draws what changed, once per frame. */
  render(): void;
  /** Where a world point is on the page. */
  toPage(x: number, y: number): { x: number; y: number };
}

const TITLE = 38;

const translate = (x: number, y: number): Matrix2D => ({ a: 1, b: 0, c: 0, d: 1, e: x, f: y });

type Ctx = Parameters<ComponentSpec<FrameState>["draw"]>[0];

interface FrameLook {
  readonly width: number;
  readonly title: string;
  readonly colors: Palette;
}

/** The scrollbar: where the content that shows sits in the whole. */
const drawScrollbar = (ctx: Ctx, width: number, state: FrameState) => {
  const track = state.view - 12;
  const bar = Math.max(24, (track * state.view) / state.content);
  const top = TITLE + 6 + ((track - bar) * state.scroll) / (state.content - state.view);
  ctx.beginPath();
  ctx.roundRect(width - 6, top, 3, bar, 1.5);
  ctx.fill();
};

/** A grip of dots: the frame is what moves the card. */
const drawGrip = (ctx: Ctx, width: number) => {
  for (let i = 0; i < 6; i++) {
    ctx.fillRect(width - 22 + (i % 2) * 5, TITLE / 2 - 5 + Math.floor(i / 2) * 5, 2, 2);
  }
};

const drawFrame = (ctx: Ctx, look: FrameLook, state: FrameState) => {
  const { width, colors: k } = look;
  ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.roundRect(0, 0, width, TITLE + state.view, 12);
  ctx.fillStyle = k.panel;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = k.border;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.font = `600 13.5px ${FONT}`;
  ctx.fillStyle = k.text;
  ctx.textBaseline = "middle";
  ctx.fillText(look.title, 14, TITLE / 2 + 1);
  ctx.fillStyle = k.muted;
  drawGrip(ctx, width);
  ctx.fillStyle = k.border;
  ctx.fillRect(0, TITLE - 1, width, 1);
  if (state.content > state.view) {
    ctx.fillStyle = k.muted;
    drawScrollbar(ctx, width, state);
  }
};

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
    private readonly layer: CardHost,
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
    return this.layer.components.mount({
      ...spec,
      id,
      parent: this.group,
      transform: this.contentTransform(),
      // Clipped to the part of the content that shows, which hit tests follow too.
      draw: (ctx, state, view) => {
        if (this.options.height === undefined) {
          spec.draw(ctx, state, view);
          return;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, this.scroll, this.options.width, this.view);
        ctx.clip();
        spec.draw(ctx, state, view);
        ctx.restore();
      },
    });
  }

  get<S>(id: string): ComponentHandle<S> | undefined {
    return this.layer.components.get<S>(this.key(id));
  }

  /** Repaints for a new palette, preserving mounted widgets and their interaction state. */
  redraw(): void {
    this.frame.redraw();
    for (const id of this.children) {
      this.layer.components.get(id)?.redraw();
    }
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
    if (dy !== 0) {
      this.shiftChildren(dy);
    }
    this.frame.setState({ scroll: this.scroll, content: this.content, view: this.view });
  }

  local(event: RouterEvent): { x: number; y: number } {
    return { x: event.point.x - this.x, y: event.point.y - this.y - TITLE + this.scroll };
  }

  toPage(x: number, y: number): { x: number; y: number } {
    return this.layer.toPage(this.x + x, this.y + TITLE + y - this.scroll);
  }

  /** Moves the widgets up by `dy`, drawing them again for the new clip when the card clips them. */
  private shiftChildren(dy: number): void {
    const clipped = this.options.height !== undefined;
    for (const id of this.children) {
      this.layer.components.move(id, translate(0, -dy));
      if (clipped) {
        this.layer.components.get(id)?.redraw();
      }
    }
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
        drawFrame(ctx, { width, title, colors: this.colors }, state);
      },
      on: {
        dragstart: (event) => {
          event.stopPropagation();
        },
        drag: (event) => {
          event.stopPropagation();
          this.dragBy(event.delta ?? { x: 0, y: 0 });
        },
        dragend: (event) => {
          event.stopPropagation();
          this.options.onMove?.(this.x, this.y);
        },
      },
    };
  }

  private dragBy(delta: { x: number; y: number }): void {
    this.x += delta.x;
    this.y += delta.y;
    this.layer.components.move(this.group, translate(delta.x, delta.y));
    this.layer.render();
  }
}
