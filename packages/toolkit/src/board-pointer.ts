// What the pointer does on a board's drawing: hovering outlines and tooltips, clicking selects, dragging moves what is
// selected with snapping, drags the view on empty board or lassoes with Shift, and Delete removes what is selected.
import type { Components, EventRouter, Point, RouterEvent, Scene } from "canvas-ir";
import type { BoardConnectors } from "./board-connectors";
import { dragAnchors, lassoPick, snapDrag } from "./board-drag";
import type { Drag } from "./board-drag";
import type { BoardEvents, BoardHooks, Grab, SnapSettings } from "./board-types";
import type { Viewport } from "./viewport";

/** What the pointer acts through: the board's scene, router, selection, components and hooks, read each time. */
export interface PointingHost {
  readonly scene: Scene;
  readonly router: EventRouter;
  readonly selected: readonly string[];
  readonly hooks: BoardHooks;
  readonly viewport: Viewport;
  readonly components: Components;
  readonly connectors: BoardConnectors;
  /** Whether a drawing tool is drawing, when tooltips stay hidden. */
  readonly tools: { readonly drawing: boolean };
  snapSettings(): SnapSettings;
  select(ids: readonly string[]): void;
  remove(ids: readonly string[]): void;
  exists(id: string): boolean;
  emit<K extends keyof BoardEvents>(name: K, ...args: BoardEvents[K]): void;
  render(): void;
  /** Caches what is below and above things being dragged, so each frame draws two bitmaps and them; and lets go. */
  liftDragged(ids: readonly string[]): void;
  dropDragged(): void;
}

const shifted = (event: RouterEvent): boolean => "shiftKey" in event.input && event.input.shiftKey;

/** Ctrl or Cmd held turns snapping off for a drag. */
const snapping = (event: RouterEvent): boolean =>
  !("ctrlKey" in event.input && (event.input.ctrlKey || event.input.metaKey));

/** What a click or drag acts on: the outermost group around the op, or the op itself with Alt held. */
const objectOf = (event: RouterEvent): string | null => {
  if (event.target === null) {
    return null;
  }
  if ("altKey" in event.input && event.input.altKey) {
    return event.target;
  }
  return event.path[event.path.length - 1] ?? event.target;
};

/** A selection toggled by a Shift-click on `id`: added when it wasn't in it, taken out when it was. */
const toggled = (selection: readonly string[], id: string | null): readonly string[] => {
  if (id === null) {
    return selection;
  }
  return selection.includes(id) ? selection.filter((each) => each !== id) : [...selection, id];
};

/** Moves things by a step, telling the host each one moved, so what depends on it follows. */
export const moveThings = (
  board: { readonly components: Components; readonly hooks: BoardHooks },
  ids: readonly string[],
  step: Point,
): void => {
  for (const id of ids) {
    board.components.move(id, { a: 1, b: 0, c: 0, d: 1, e: step.x, f: step.y });
    board.hooks.moved?.(id, step.x, step.y);
  }
};

export class Pointing {
  hover: string | null = null;

  tip: { text: string; x: number; y: number } | null = null;

  dragging: Drag | null = null;

  snapMark: { x: number; y: number; kind: string } | null = null;

  lasso: Point[] | null = null;

  private hoverPath: readonly string[] = [];

  private panFrom: Point | null = null;

  private grabbed: Grab | null = null;

  constructor(private readonly host: PointingHost) {}

  /** Listens to a router for the board's hovering, clicks, drags and keys. */
  bind(router: EventRouter): void {
    router.on("*", "enter", (event) => {
      this.hoverPath = event.path;
      this.host.hooks.enter?.(event);
      this.hover = objectOf(event);
      this.host.render();
    });
    router.on("*", "leave", () => {
      // An enter for whatever is under the pointer now follows, if anything is.
      this.hover = null;
      this.hoverPath = [];
      this.host.render();
    });
    router.on("*", "click", (event) => {
      this.click(event);
    });
    router.on("*", "dragstart", (event) => {
      this.dragStart(event);
    });
    router.on("*", "drag", (event) => {
      this.drag(event);
    });
    router.on("*", "dragend", () => {
      this.dragEnd();
    });
    router.on("*", "keydown", (event) => {
      const { key } = event.input as { key: string };
      const selection = this.host.selected;
      if ((key === "Delete" || key === "Backspace") && selection.length > 0) {
        this.host.emit("log", `remove ${selection.join(", ")}`);
        this.host.remove(selection);
      }
    });
  }

  /** Shows the host's tooltip for what is under the pointer, beside it. */
  showTooltip(screen: Point): void {
    const text = this.tooltipAt(screen);
    const next = text === null ? null : { text, x: screen.x + 14, y: screen.y + 14 };
    if (JSON.stringify(next) === JSON.stringify(this.tip)) {
      return;
    }
    this.tip = next;
    this.host.render();
  }

  /** The host's text for what is under a screen point; none while a tool draws. */
  private tooltipAt(screen: Point): string | null {
    const { host } = this;
    if (this.hoverPath.length === 0 || host.tools.drawing || !host.hooks.tooltip) {
      return null;
    }
    return host.hooks.tooltip(host.router.toWorld(screen), this.hoverPath);
  }

  private click(event: RouterEvent): void {
    const id = objectOf(event);
    const alone = id === null ? [] : [id];
    this.host.select(shifted(event) ? toggled(this.host.selected, id) : alone);
    const inside = event.path.length > 1 ? ` in ${event.path.slice(1).join(" < ")}` : "";
    this.host.emit("log", `click ${event.target ?? "empty space"}${inside}`);
  }

  private dragStart(event: RouterEvent): void {
    const grab = this.host.hooks.grab?.(event) ?? null;
    if (grab) {
      this.grabbed = grab;
      return;
    }
    const id = objectOf(event);
    if (id === null) {
      this.startEmpty(event);
      return;
    }
    const { host } = this;
    const ids = this.dragged(id);
    this.dragging = { ids, anchors: dragAnchors(host.scene, ids), moved: { x: 0, y: 0 } };
    host.liftDragged(ids);
    host.emit("log", `drag ${ids.join(", ")}`);
  }

  /** Dragging a selected thing moves the whole selection, and whatever moves with it. */
  private dragged(id: string): string[] {
    const { host } = this;
    if (!host.selected.includes(id)) {
      host.select([id]);
    }
    const picked = host.selected.includes(id) ? host.selected : [id];
    return (host.hooks.expand?.(picked) ?? [...picked]).filter((each) => host.exists(each));
  }

  /** A drag on empty board lassoes with Shift held, and otherwise pans. */
  private startEmpty(event: RouterEvent): void {
    if (shifted(event)) {
      this.lasso = [this.host.router.toWorld(event.screen)];
    } else {
      this.panFrom = event.screen;
    }
  }

  private drag(event: RouterEvent): void {
    if (this.grabbed) {
      this.grabbed.drag(event.point);
      return;
    }
    if (this.dragging) {
      this.dragTo(event.total ?? { x: 0, y: 0 }, snapping(event));
      this.host.emit("selected", this.host.selected);
    } else if (this.lasso) {
      this.lasso.push(this.host.router.toWorld(event.screen));
    } else if (this.panFrom) {
      // Pan by the pointer's movement in screen pixels; world deltas shift as the view moves.
      const pan = { x: event.screen.x - this.panFrom.x, y: event.screen.y - this.panFrom.y };
      this.panFrom = event.screen;
      this.host.viewport.panBy(pan.x, pan.y);
      return;
    }
    this.host.render();
  }

  /** Moves what is dragged so that, if one of its anchors lands near another thing's snap point, it lands on it. */
  private dragTo(total: Point, snap: boolean): void {
    const drag = this.dragging;
    if (!drag) {
      return;
    }
    const { target, mark } = snap ? this.snapped(drag, total) : { target: total, mark: null };
    this.snapMark = mark;
    const step = { x: target.x - drag.moved.x, y: target.y - drag.moved.y };
    if (step.x === 0 && step.y === 0) {
      return;
    }
    moveThings(this.host, drag.ids, step);
    drag.moved = target;
  }

  private snapped(drag: Drag, total: Point) {
    const settings = this.host.snapSettings();
    if (!settings.on || settings.kinds.length === 0) {
      return { target: total, mark: null };
    }
    const exclude = [...drag.ids, ...(this.host.hooks.following?.(drag.ids) ?? [])];
    const radius = settings.radius / this.host.viewport.zoom;
    return snapDrag(
      this.host.scene,
      { anchors: drag.anchors, total },
      { settings, radius, exclude },
    );
  }

  private dragEnd(): void {
    this.grabbed?.end();
    this.grabbed = null;
    if (this.lasso && this.lasso.length > 2) {
      const picked = lassoPick(this.host.scene, this.lasso);
      this.host.select(picked);
      this.host.emit("log", `lasso picked ${String(picked.length)}`);
    }
    this.endDrag();
    this.lasso = null;
    this.snapMark = null;
    this.panFrom = null;
    this.host.render();
  }

  /** A drag that moved tells the host, after the connectors dragged whole have moved their loose ends. */
  private endDrag(): void {
    const drag = this.dragging;
    if (drag && (drag.moved.x !== 0 || drag.moved.y !== 0)) {
      for (const id of drag.ids.filter((each) => this.host.connectors.has(each))) {
        this.host.connectors.moved(id, drag.moved);
      }
      this.host.emit("changed", { kind: "moved", ids: drag.ids });
    }
    this.dragging = null;
    this.host.dropDragged();
  }
}
