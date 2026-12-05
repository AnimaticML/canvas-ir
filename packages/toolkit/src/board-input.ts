// A board canvas's pointers, wheel and keys: the cards get the pointer where they are, a drawing tool takes it while it
// draws, two fingers pinch the view, and the board's router gets the rest.
import type { EventRouter, Point } from "canvas-ir";
import type { Pointing } from "./board-pointer";
import { TOOL_KEYS } from "./board-types";
import type { BoardOptions, Modifiers } from "./board-types";
import type { CardLayer } from "./cards";
import type { TextInput } from "./controls";
import type { Gestures } from "./gestures";
import type { ToolName, Tools } from "./tools";
import type { Viewport } from "./viewport";
import { wheelPixels, wheelZoom } from "./viewport";
import { WheelGesture } from "./wheel";

type Target = Pick<EventTarget, "addEventListener" | "removeEventListener">;

/** A wheel at a screen point, in pixels. */
export type WheelInput = Point & Modifiers & { deltaX: number; deltaY: number; timeStamp?: number };

/** What the input acts on: the board's canvas, tools, fingers, view and pointer, and its router, read each time. */
export interface InputHost {
  readonly options: BoardOptions;
  readonly cards: CardLayer | undefined;
  readonly text: TextInput;
  readonly tools: Tools;
  readonly fingers: Gestures;
  readonly viewport: Viewport;
  readonly pointing: Pointing;
  readonly router: EventRouter;
  cursor(): string;
  render(): void;
  useTool(name: ToolName): void;
  /** Keeps what takes a listener off again, for when the board is disposed. */
  track(undo: () => void): void;
}

const modifiers = (event: MouseEvent | KeyboardEvent): Modifiers => ({
  altKey: event.altKey,
  shiftKey: event.shiftKey,
  ctrlKey: event.ctrlKey,
  metaKey: event.metaKey,
});

function modalOwnsKeys(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("dialog:modal") !== null;
}

export class BoardInput {
  /** Whether the keyboard goes to the cards, as after a press on one. */
  keysToCards = false;

  /** Whether the pointer is over the cards. */
  overCards = false;

  private cardPress = false;

  /** Whether the last wheel offered to the board's router went on to the board, kept by nothing on it. */
  private wheelFree = false;

  private boardPress = false;

  /** Classifies wheel bursts on free board space. */
  private readonly wheelGesture = new WheelGesture();

  constructor(private readonly host: InputHost) {}

  /** A wheel went through everything on the board without being kept. */
  freeWheel(): void {
    this.wheelFree = true;
  }

  /**
   * Offers a wheel at a screen point to the cards and then to what is on the board (a card or a table that scrolls);
   * true when one kept it, false when it is free to zoom the board.
   */
  offer(input: WheelInput): boolean {
    const { cards } = this.host;
    if (cards?.hits(input) && cards.wheel(input)) {
      return true;
    }
    this.wheelFree = false;
    this.host.router.wheel(input);
    if (this.freed()) {
      return false;
    }
    this.host.render();
    return true;
  }

  /** Draws the board again whenever its stage changes size. */
  observe(stage: HTMLElement): void {
    if (typeof ResizeObserver === "undefined") {
      return;
    }
    const observer = new ResizeObserver(() => {
      this.host.render();
    });
    observer.observe(stage);
    this.host.track(() => {
      observer.disconnect();
    });
  }

  /** Listens to the canvas's pointers and wheel, and to `keys` for the keyboard. */
  listen(keys: Target): void {
    const { canvas } = this.host.options;
    this.listenPointers(canvas);
    this.listenTo(canvas, {
      type: "wheel",
      listener: (event) => {
        this.wheel(event);
      },
      options: { passive: false },
    });
    this.listenTo(keys, {
      type: "keydown",
      listener: (event) => {
        this.key(event);
      },
    });
  }

  private listenPointers(canvas: HTMLCanvasElement): void {
    this.listenTo(canvas, {
      type: "pointerdown",
      listener: (event) => {
        this.down(event);
      },
    });
    this.listenTo(canvas, {
      type: "pointermove",
      listener: (event) => {
        this.move(event);
      },
    });
    this.listenTo(canvas, {
      type: "pointerup",
      listener: (event) => {
        this.up(event);
      },
    });
    this.listenTo(canvas, {
      type: "pointercancel",
      listener: (event) => {
        this.cancel(event);
      },
    });
    this.listenTo(canvas, {
      type: "pointerleave",
      listener: (event) => {
        this.leave(event);
      },
    });
  }

  private freed(): boolean {
    return this.wheelFree;
  }

  private point(event: MouseEvent): Point {
    const box = this.host.options.canvas.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private pointer(event: PointerEvent) {
    return { ...this.point(event), button: event.button, ...modifiers(event) };
  }

  private down(event: PointerEvent): void {
    const { cards, tools, fingers } = this.host;
    const { canvas } = this.host.options;
    // A pointer a host page forwards, as a page showing the board on a 3D panel does, can't be captured here.
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Nothing to capture.
    }
    // Keeps focus where it is, so the text tool's hidden textarea keeps the keyboard.
    event.preventDefault();
    this.host.text.release();
    const at = this.point(event);
    // The arrow tool starts on cards too, to hold on to what is there.
    if (cards?.hits(at) && tools.current !== "arrow") {
      this.cardPress = true;
      this.keysToCards = true;
      cards.down(at, event);
      return;
    }
    this.keysToCards = false;
    this.boardPress = true;
    fingers.down(event.pointerId, at);
    // A drawing tool takes the press; the select tool hands it to the router.
    if (!fingers.multiTouch && !tools.down(at, event.shiftKey)) {
      this.host.router.pointerDown(this.pointer(event));
    }
  }

  /** Over the cards, unless a press on the board is held: they get the pointer, and say what cursor shows. */
  private moveOnCards(event: PointerEvent, cards: CardLayer): boolean {
    const at = this.point(event);
    if (this.boardPress || !cards.hits(at)) {
      return false;
    }
    if (!this.overCards) {
      this.host.router.pointerLeave(this.pointer(event));
      this.host.pointing.tip = null;
      this.host.render();
    }
    this.overCards = true;
    cards.move(at, event);
    this.host.options.canvas.style.cursor = cards.components.cursor ?? "default";
    return true;
  }

  private move(event: PointerEvent): void {
    const { cards, fingers, tools } = this.host;
    if (this.cardPress) {
      cards?.move(this.point(event), event);
      return;
    }
    if (cards && this.moveOnCards(event, cards)) {
      return;
    }
    this.leaveCards(event);
    fingers.move(event.pointerId, this.point(event));
    if (fingers.multiTouch) {
      return;
    }
    if (tools.drawing) {
      tools.move(this.point(event), event.shiftKey);
    } else {
      this.host.router.pointerMove(this.pointer(event));
    }
    this.host.pointing.showTooltip(this.point(event));
  }

  /** Off the cards again: they hear the pointer leave, and the board's cursor shows. */
  private leaveCards(event: PointerEvent): void {
    if (!this.overCards) {
      return;
    }
    this.host.cards?.router.pointerLeave(this.pointer(event));
    this.overCards = false;
    this.host.options.canvas.style.cursor = this.host.cursor();
  }

  private up(event: PointerEvent): void {
    const { cards, fingers, tools } = this.host;
    if (this.cardPress) {
      this.cardPress = false;
      cards?.up(this.point(event), event);
      return;
    }
    const pinched = fingers.multiTouch;
    fingers.up(event.pointerId, this.point(event));
    this.boardPress = fingers.active > 0;
    if (pinched) {
      return;
    }
    if (tools.drawing) {
      tools.up();
    } else {
      this.host.router.pointerUp(this.pointer(event));
    }
  }

  private cancel(event: PointerEvent): void {
    this.host.fingers.cancel(event.pointerId);
    this.cardPress = false;
    this.boardPress = false;
    this.host.cards?.cancel();
    this.host.router.pointerCancel();
  }

  private leave(event: PointerEvent): void {
    this.overCards = false;
    this.host.cards?.router.pointerLeave(this.pointer(event));
    this.host.router.pointerLeave(this.pointer(event));
    this.host.pointing.tip = null;
    this.host.render();
  }

  /** A card, or anything on the board that scrolls, keeps the wheel; elsewhere the board pans or zooms. */
  private wheel(event: WheelEvent): void {
    event.preventDefault();
    const position = this.point(event);
    const { x: deltaX, y: deltaY } = wheelPixels(event, this.host.options.canvas.clientHeight);
    const input = { ...position, deltaX, deltaY, timeStamp: event.timeStamp, ...modifiers(event) };
    if (this.offer(input)) {
      return;
    }
    const sample = { deltaX, deltaY, timeStamp: event.timeStamp, ctrlKey: event.ctrlKey };
    if (this.wheelGesture.push(sample) === "zoom") {
      this.host.viewport.zoomAt(wheelZoom(deltaY), position);
    } else {
      this.host.viewport.panBy(-deltaX, -deltaY);
    }
  }

  private key(event: KeyboardEvent): void {
    // Typing in a text field goes through its hidden textarea, which keeps its keys.
    if (event.defaultPrevented || this.host.text.active || modalOwnsKeys(event.target)) {
      return;
    }
    const keys = { key: event.key, ...modifiers(event) };
    if (this.toCards(event, keys)) {
      return;
    }
    const tool = this.toolOf(event);
    if (tool) {
      this.host.useTool(tool);
    } else if (event.key === "Escape" && this.host.tools.current !== "select") {
      this.host.useTool("select");
    } else {
      this.host.router.keyDown(keys);
    }
  }

  /** Keys go to the cards after a press on one; Space and the arrows work their controls, not the page's scroll. */
  private toCards(event: KeyboardEvent, keys: Modifiers & { key: string }): boolean {
    const { cards } = this.host;
    if (!this.keysToCards || !cards) {
      return false;
    }
    if (event.key === " " || event.key.startsWith("Arrow")) {
      event.preventDefault();
    }
    cards.router.keyDown(keys);
    return true;
  }

  /** The tool a key chooses, pressed without Ctrl, Cmd or Alt. */
  private toolOf(event: KeyboardEvent): ToolName | undefined {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return undefined;
    }
    return (this.host.options.toolKeys ?? TOOL_KEYS)[event.key.toLowerCase()];
  }

  private listenTo<K extends keyof HTMLElementEventMap>(
    target: Target,
    listening: {
      type: K;
      listener: (e: HTMLElementEventMap[K]) => void;
      options?: AddEventListenerOptions;
    },
  ): void {
    const { type, options } = listening;
    const handler = listening.listener as EventListener;
    target.addEventListener(type, handler, options);
    this.host.track(() => {
      target.removeEventListener(type, handler, options);
    });
  }
}
