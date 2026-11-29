// Pointers turned into gestures: a tap, a drag, a two-finger pinch and twist. It decides only what kind of gesture the pointers
// make; what a tap selects, what a drag moves and what a pinch zooms is the host's, which handles them in its own
// coordinates and commits what they mean. It knows nothing of the DOM: `bindGestures` (dom.ts) feeds it a canvas's
// pointer events, and tests feed it points.
//
// The rules every board ended up writing by hand:
// - A press becomes a drag only once it has moved past a few pixels; until then its release is a tap.
// - A second finger turns the press into a pinch: the press is cancelled (no tap, no drag end), so whatever it began,
//   such as a pressed button, can let go.
// - After a pinch, the finger left on the screen does nothing until every finger is up: it must not resume a drag or
//   tap on release.
// - A cancelled pointer (the browser took it for scrolling, or the window lost it) ends the gesture without a tap.
import type { Point } from "canvas-ir";
import { present } from "./nth";

export interface DragEvent {
  readonly pointerId: number;
  /** Where the pointer is now and where the press began, in the coordinates it was fed in. */
  readonly point: Point;
  readonly start: Point;
  /** The movement since the last drag event, and since the press began. */
  readonly delta: Point;
  readonly total: Point;
}

export interface PinchEvent {
  /** The middle of the two fingers, and how far apart they are. */
  readonly center: Point;
  readonly distance: number;
  /** The direction from the first finger to the second, in radians, clockwise on screen from the x axis. */
  readonly angle: number;
  /** Since the last pinch event: the change in their spread as a factor, and how far their middle moved. */
  readonly scale: number;
  readonly pan: Point;
  /** Since the last pinch event, how far the fingers turned, in radians, clockwise on screen; never more than half a turn. */
  readonly twist: number;
}

/** An angle brought within half a turn either way (from -π up to π), so a twist across the ±π seam is the short way round. */
export const wrapAngle = (value: number): number =>
  value - Math.floor((value + Math.PI) / (2 * Math.PI)) * 2 * Math.PI;

export interface GestureHandlers {
  /** A first pointer went down: a press began. */
  press?(point: Point, pointerId: number): void;
  /** A pointer moved with nothing pressed, as a mouse hovering. */
  hover?(point: Point): void;
  dragStart?(e: DragEvent): void;
  drag?(e: DragEvent): void;
  dragEnd?(e: DragEvent): void;
  /** A press let go where it began. */
  tap?(point: Point, pointerId: number): void;
  pinchStart?(e: PinchEvent): void;
  pinch?(e: PinchEvent): void;
  pinchEnd?(): void;
  /** A press or drag ended without a tap or drag end: a second finger came, or the pointer was cancelled. */
  cancel?(): void;
}

export interface GestureOptions {
  /** How far a press moves, in pixels, before it is a drag rather than a tap. Default 6. */
  readonly slop?: number;
}

/** A single press: which pointer, where it began and last was, and whether it has become a drag. */
interface Press {
  readonly id: number;
  readonly start: Point;
  last: Point;
  dragging: boolean;
}

export class Gestures {
  private readonly pointers = new Map<number, Point>();

  private readonly slop: number;

  /** The single press under way, if any. */
  private press: Press | null = null;

  /** More than one finger has been down since the screen was last clear: nothing taps or drags until it is. */
  private multi = false;

  private spread: { ids: [number, number]; distance: number; center: Point; angle: number } | null =
    null;

  constructor(
    private readonly on: GestureHandlers,
    options: GestureOptions = {},
  ) {
    this.slop = options.slop ?? 6;
  }

  /** How many pointers are down. */
  get active(): number {
    return this.pointers.size;
  }

  get pinching(): boolean {
    return this.spread !== null;
  }

  /** Whether more than one finger has been down since the screen was last clear: a host stops routing the press. */
  get multiTouch(): boolean {
    return this.multi;
  }

  get dragging(): boolean {
    return !!this.press?.dragging;
  }

  down(id: number, point: Point): void {
    this.pointers.set(id, point);
    if (this.pointers.size === 1 && !this.multi) {
      this.press = { id, start: point, last: point, dragging: false };
      this.on.press?.(point, id);
      return;
    }
    this.multi = true;
    this.cancelPress();
    if (!this.spread && this.pointers.size >= 2) {
      const [first, second] = [...this.pointers.keys()] as [number, number];
      const state = this.measure(first, second);
      this.spread = { ids: [first, second], ...state };
      this.on.pinchStart?.({ ...state, scale: 1, pan: { x: 0, y: 0 }, twist: 0 });
    }
  }

  move(id: number, point: Point): void {
    if (!this.pointers.has(id)) {
      if (this.pointers.size === 0) {
        this.on.hover?.(point);
      }
      return;
    }
    this.pointers.set(id, point);
    if (this.spread) {
      this.movePinch(id);
    } else if (this.press?.id === id) {
      this.movePress(this.press, point);
    }
  }

  up(id: number, point?: Point): void {
    const last = this.pointers.get(id);
    if (!last) {
      return;
    }
    this.pointers.delete(id);
    this.endSpread(id);
    if (this.press?.id === id) {
      this.endPress(this.press, point ?? last);
    }
    if (this.pointers.size === 0) {
      this.multi = false;
    }
  }

  /** A press ends: a drag ends where it is, and a press that never moved far is a tap. */
  private endPress(pointer: Press, at: Point): void {
    this.press = null;
    if (pointer.dragging) {
      this.on.dragEnd?.(this.dragEvent(pointer, at));
    } else {
      this.on.tap?.(at, pointer.id);
    }
  }

  /** A pointer the browser cancelled; with no id, every pointer (the window lost them all). */
  cancel(id?: number): void {
    const ids = id === undefined ? [...this.pointers.keys()] : [id];
    for (const each of ids.filter((pointer) => this.pointers.has(pointer))) {
      this.pointers.delete(each);
      this.endSpread(each);
      if (this.press?.id === each) {
        this.cancelPress();
      }
    }
    this.multi = this.pointers.size > 0;
  }

  /** The press under way stops: a second finger, or a lost pointer. */
  private cancelPress(): void {
    if (this.press) {
      this.press = null;
      this.on.cancel?.();
    }
  }

  private movePinch(id: number): void {
    const was = this.spread;
    if (!was?.ids.includes(id)) {
      return;
    }
    const state = this.measure(...was.ids);
    this.spread = { ids: was.ids, ...state };
    this.on.pinch?.({
      ...state,
      scale: state.distance / Math.max(1, was.distance),
      pan: { x: state.center.x - was.center.x, y: state.center.y - was.center.y },
      twist: wrapAngle(state.angle - was.angle),
    });
  }

  /** A press becomes a drag once it has moved further than the slop, and then drags. */
  private movePress(pointer: Press, point: Point): void {
    if (!pointer.dragging) {
      if (Math.hypot(point.x - pointer.start.x, point.y - pointer.start.y) <= this.slop) {
        return;
      }
      pointer.dragging = true;
      this.on.dragStart?.(this.dragEvent(pointer, pointer.start));
    }
    this.on.drag?.(this.dragEvent(pointer, point));
    pointer.last = point;
  }

  private endSpread(id: number): void {
    if (this.spread?.ids.includes(id)) {
      this.spread = null;
      this.on.pinchEnd?.();
    }
  }

  private measure(
    first: number,
    second: number,
  ): { distance: number; center: Point; angle: number } {
    const from = present(this.pointers.get(first), "first finger");
    const to = present(this.pointers.get(second), "second finger");
    return {
      distance: Math.hypot(from.x - to.x, from.y - to.y),
      center: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
      angle: Math.atan2(to.y - from.y, to.x - from.x),
    };
  }

  private dragEvent(pointer: { id: number; start: Point; last: Point }, point: Point): DragEvent {
    return {
      pointerId: pointer.id,
      point,
      start: pointer.start,
      delta: { x: point.x - pointer.last.x, y: point.y - pointer.last.y },
      total: { x: point.x - pointer.start.x, y: point.y - pointer.start.y },
    };
  }
}
