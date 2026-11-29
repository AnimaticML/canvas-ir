// Browser wiring for a board on a canvas: sizing it to the device's pixels, drawing once a frame however many changes
// come before it, and feeding its pointer and wheel events to gestures in the canvas's own CSS pixels. Everything here
// needs a DOM; the view and gesture logic (viewport.ts, gestures.ts) doesn't.
import type { Point } from "canvas-ir";
import type { Gestures } from "./gestures";
import { wheelPixels } from "./viewport";

export interface Frame {
  /** The canvas's size in CSS pixels, and canvas pixels per CSS pixel. */
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
  /** Whether the canvas's pixel size changed since the last frame, so a renderer needs its view set again. */
  readonly resized: boolean;
}

export interface CanvasHostOptions {
  /** Draws a frame: set the renderer's view from the viewport at `frame.pixelRatio`, then render. */
  readonly draw: (frame: Frame) => void;
  /** The most canvas pixels per CSS pixel: 2 keeps a 3× phone's canvas a little lighter. Default: the device's. */
  readonly maxPixelRatio?: number;
  /** The CSS size to draw at. Default: the canvas's own laid-out size. */
  readonly measure?: () => { width: number; height: number };
  /** Draw on resize. Default true. */
  readonly observeResize?: boolean;
}

export interface CanvasHost {
  /** Asks for a frame; several asks before it come to one. */
  schedule(): void;
  /** Draws now, if a frame was asked for or the size changed. */
  flush(): void;
  readonly size: { width: number; height: number; pixelRatio: number };
  dispose(): void;
}

/** A canvas kept at its laid-out size in device pixels, drawn at most once a frame. */
class CanvasMount implements CanvasHost {
  readonly size = { width: 0, height: 0, pixelRatio: 1 };

  private frame = 0;

  private wanted = false;

  private alive = true;

  private readonly observer: ResizeObserver | null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly options: CanvasHostOptions,
  ) {
    this.observer =
      options.observeResize === false || typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(() => {
            this.schedule();
          });
    this.observer?.observe(canvas);
    this.schedule();
  }

  schedule(): void {
    this.wanted = true;
    if (this.alive && !this.frame) {
      this.frame = requestAnimationFrame(() => {
        this.draw();
      });
    }
  }

  flush(): void {
    if (!this.wanted) {
      return;
    }
    if (this.frame) {
      cancelAnimationFrame(this.frame);
    }
    this.draw();
  }

  dispose(): void {
    this.alive = false;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
    }
    this.frame = 0;
    this.observer?.disconnect();
  }

  private draw(): void {
    this.frame = 0;
    if (!this.alive) {
      return;
    }
    this.wanted = false;
    const ratio = Math.min(
      globalThis.devicePixelRatio || 1,
      this.options.maxPixelRatio ?? Infinity,
    );
    const css = this.options.measure?.() ?? this.canvas.getBoundingClientRect();
    const resized = this.resize(css, ratio);
    this.options.draw({ width: css.width, height: css.height, pixelRatio: ratio, resized });
  }

  /** Sizes the canvas to `css` at `ratio` canvas pixels each; says whether anything changed. */
  private resize(css: { width: number; height: number }, ratio: number): boolean {
    const { canvas, size } = this;
    const w = Math.max(1, Math.round(css.width * ratio));
    const h = Math.max(1, Math.round(css.height * ratio));
    const resized =
      canvas.width !== w ||
      canvas.height !== h ||
      size.pixelRatio !== ratio ||
      size.width !== css.width ||
      size.height !== css.height;
    if (canvas.width !== w) {
      canvas.width = w;
    }
    if (canvas.height !== h) {
      canvas.height = h;
    }
    Object.assign(size, { width: css.width, height: css.height, pixelRatio: ratio });
    return resized;
  }
}

/** Keeps a canvas at its laid-out size in device pixels and draws it at most once a frame. */
export const mountCanvas = (canvas: HTMLCanvasElement, options: CanvasHostOptions): CanvasHost =>
  new CanvasMount(canvas, options);

export interface WheelInput {
  /** Where the wheel turned, in the element's CSS pixels, and how far, in pixels whatever the device counted in. */
  readonly point: Point;
  readonly deltaX: number;
  readonly deltaY: number;
  readonly timeStamp: number;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
}

/**
 * Something drawn over the board that takes its own pointers, such as a layer of cards: a press on it, and a pointer
 * hovering over it, go to it instead of the gestures. `CardLayer` is one.
 */
export interface PointerLayer {
  /** Whether it has something under a point, in the element's CSS pixels. */
  hits(point: Point): boolean;
  down(point: Point, e: PointerEvent): void;
  move(point: Point, e: PointerEvent): void;
  up(point: Point, e: PointerEvent): void;
  cancel(): void;
  /** The pointer moved off it, onto the board or out of the element. */
  leave(point: Point): void;
}

export interface BindOptions {
  /** Keep a pointer that pressed here while it moves elsewhere. Default true. */
  readonly capture?: boolean;
  /** The wheel, already in pixels. Return false to let the page scroll instead; anything else keeps it. */
  readonly wheel?: (input: WheelInput) => unknown;
  /** The pointer left the element with nothing pressed. */
  readonly leave?: () => void;
  /** Every pointer event before the gestures see it, for hosts that also feed an EventRouter its modifier keys. */
  readonly raw?: (e: PointerEvent, point: Point) => void;
  /** A layer over the board that takes the presses and hovers over what it has; the board's gestures get the rest. */
  readonly above?: PointerLayer;
}

/** An element's pointer and wheel events fed to gestures, or to the layer above where it has something. */
class GestureBinding {
  /** Pointers pressed on the layer above, which it keeps until they are up. */
  private readonly claimed = new Set<number>();

  /** Whether a pointer hovers over the layer above. */
  private over = false;

  private readonly listeners: {
    [K in keyof HTMLElementEventMap]?: (event: HTMLElementEventMap[K]) => void;
  } = {
    pointerdown: (event) => {
      this.down(event);
    },
    pointermove: (event) => {
      this.move(event);
    },
    pointerup: (event) => {
      this.up(event);
    },
    pointercancel: (event) => {
      this.cancel(event);
    },
    pointerleave: (event) => {
      this.leave(event);
    },
    wheel: (event) => {
      this.wheel(event);
    },
  };

  constructor(
    private readonly element: HTMLElement,
    private readonly gestures: Gestures,
    private readonly options: BindOptions,
  ) {
    for (const [type, listener] of Object.entries(this.listeners)) {
      element.addEventListener(
        type,
        listener as EventListener,
        type === "wheel" ? { passive: false } : {},
      );
    }
  }

  dispose(): void {
    for (const [type, listener] of Object.entries(this.listeners)) {
      this.element.removeEventListener(type, listener as EventListener);
    }
  }

  private at(event: { clientX: number; clientY: number }): Point {
    const box = this.element.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  /** The point of a pointer event, after the host has seen it. */
  private seen(event: PointerEvent): Point {
    const point = this.at(event);
    this.options.raw?.(event, point);
    return point;
  }

  /** The layer above, when it is free to take a pointer: no gesture is under way on the board. */
  private get free(): PointerLayer | null {
    return this.options.above && this.gestures.active === 0 ? this.options.above : null;
  }

  private down(event: PointerEvent): void {
    if (this.options.capture !== false) {
      this.capture(event.pointerId);
    }
    const point = this.seen(event);
    const above = this.free;
    if (above?.hits(point)) {
      this.claimed.add(event.pointerId);
      above.down(point, event);
      return;
    }
    this.gestures.down(event.pointerId, point);
  }

  /** A pointer a host page forwards (an embedding page showing this on a 3D panel) can't be captured: that's fine. */
  private capture(pointer: number): void {
    try {
      this.element.setPointerCapture(pointer);
    } catch {
      return;
    }
  }

  private move(event: PointerEvent): void {
    const point = this.seen(event);
    const above = this.options.above;
    if (above && this.claimed.has(event.pointerId)) {
      above.move(point, event);
      return;
    }
    if (!this.hover(point, event)) {
      this.gestures.move(event.pointerId, point);
    }
  }

  /** Hands a hovering pointer to the layer above while it is over something there; says whether it took it. */
  private hover(point: Point, event: PointerEvent): boolean {
    const above = this.free;
    if (above?.hits(point)) {
      this.over = true;
      above.move(point, event);
      return true;
    }
    if (above && this.over) {
      this.over = false;
      above.leave(point);
    }
    return false;
  }

  private up(event: PointerEvent): void {
    const point = this.seen(event);
    if (this.claimed.delete(event.pointerId)) {
      this.options.above?.up(point, event);
      return;
    }
    this.gestures.up(event.pointerId, point);
  }

  private cancel(event: PointerEvent): void {
    this.seen(event);
    if (this.claimed.delete(event.pointerId)) {
      this.options.above?.cancel();
      return;
    }
    this.gestures.cancel(event.pointerId);
  }

  private leave(event: PointerEvent): void {
    if (this.over && this.claimed.size === 0) {
      this.over = false;
      this.options.above?.leave(this.at(event));
    }
    if (this.gestures.active === 0) {
      this.options.leave?.();
    }
  }

  private wheel(event: WheelEvent): void {
    if (!this.options.wheel) {
      return;
    }
    const delta = wheelPixels(event, this.element.clientHeight);
    const used = this.options.wheel({
      point: this.at(event),
      deltaX: delta.x,
      deltaY: delta.y,
      timeStamp: event.timeStamp,
      ctrlKey: event.ctrlKey,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
    });
    if (used !== false) {
      event.preventDefault();
    }
  }
}

/** Feeds an element's pointer and wheel events to gestures, in the element's CSS pixels. Returns what unbinds them. */
export const bindGestures = (
  element: HTMLElement,
  gestures: Gestures,
  options: BindOptions = {},
): (() => void) => {
  const binding = new GestureBinding(element, gestures, options);
  return () => {
    binding.dispose();
  };
};
