// The parts a board is made of that talk back to it: its drawing tools, its mirror for screen readers, and two-finger
// pinching.
import { AccessibilityLayer, applyToPoint } from "canvas-ir";
import type {
  EventRouter,
  JsonValue,
  Matrix2D,
  Point,
  RecordingContext,
  Rect,
  Scene,
} from "canvas-ir";
import type { NewEnd } from "./board-connectors";
import type { BoardEvents, BoardOptions, SnapSettings } from "./board-types";
import type { TextInput } from "./controls";
import { Gestures } from "./gestures";
import { Tools } from "./tools";
import type { ToolName } from "./tools";
import type { Viewport } from "./viewport";

/** What a board's parts act on: the board, read each time. */
export interface PartsHost {
  readonly options: BoardOptions;
  readonly scene: Scene;
  readonly router: EventRouter;
  readonly viewport: Viewport;
  readonly view: Matrix2D;
  readonly text: TextInput;
  readonly tools: Tools;
  snapSettings(): SnapSettings;
  keyAt(screen: Point): string | null;
  boxOf(key: string): Rect | null;
  connect(from: NewEnd, to: NewEnd): void;
  drawGroup(
    id: string,
    draw: (c: RecordingContext) => void,
    meta?: Record<string, JsonValue>,
  ): void;
  select(ids: readonly string[]): void;
  emit<K extends keyof BoardEvents>(name: K, ...args: BoardEvents[K]): void;
  render(): void;
  keysToCardsLayer(to?: boolean): void;
}

/** A snap for the tools' points, when snapping is on. */
const snapPoint = (board: PartsHost, world: Point) => {
  const settings = board.snapSettings();
  if (!settings.on || settings.kinds.length === 0) {
    return null;
  }
  const radius = settings.radius / board.viewport.zoom;
  const found = board.scene.snap(world, { radius, kinds: [...settings.kinds] });
  return found ? { point: found.point, kind: found.kind } : null;
};

/** The board's drawing tools: what they draw is committed as a group of its own, and selected. */
export const toolsFor = (board: PartsHost): Tools =>
  new Tools({
    scene: () => board.scene,
    toWorld: (screen) => board.router.toWorld(screen),
    pixel: () => 1 / board.viewport.zoom,
    snap: (world) => snapPoint(board, world),
    keyAt: (screen) => board.keyAt(screen),
    boxOf: (key) => board.boxOf(key),
    connect: (from, to) => {
      board.connect(from, to);
    },
    commit: (id, draw) => {
      board.drawGroup(id, draw);
      board.select([id]);
      board.emit("changed", { kind: "drawn", ids: [id] });
    },
    recorder: board.options.recorder ?? {},
    stage: board.options.stage,
    redraw: () => {
      board.render();
    },
    text: () => board.text,
    log: (line) => {
      board.emit("log", line);
    },
  });

/** Screen readers and Tab reach the board's controls through a DOM mirror; Enter or Space presses where one is drawn. */
export const mirrorFor = (board: PartsHost): AccessibilityLayer =>
  new AccessibilityLayer(board.scene, board.options.stage, {
    onFocus: (id) => {
      board.keysToCardsLayer(false);
      board.router.focusOn(id);
    },
    onActivate: (id) => {
      if (board.options.hooks?.activate?.(id)) {
        return;
      }
      const box = board.scene.bounds(id);
      if (!box) {
        return;
      }
      const point = applyToPoint(board.view, box.x + box.width / 2, box.y + box.height / 2);
      board.router.pointerDown({ x: point.x, y: point.y, button: 0 });
      board.router.pointerUp({ x: point.x, y: point.y, button: 0 });
    },
    onChange: (tree) => {
      board.emit("mirror", tree);
    },
  });

/** Two fingers on the board pinch it: the press the first began is let go, and the board zooms and pans with them. */
export const pinchFor = (board: PartsHost): Gestures =>
  new Gestures({
    cancel: () => {
      board.tools.cancel();
      board.router.pointerCancel();
    },
    pinch: ({ scale, center, pan }) => {
      board.viewport.zoomAt(scale, center);
      board.viewport.panBy(pan.x, pan.y);
    },
  });

/** The cursor: what is under the pointer asks for one, or the tool's. */
export const cursorFor = (asked: string | null, tool: ToolName): string => {
  if (asked !== null) {
    return asked;
  }
  if (tool === "select") {
    return "";
  }
  return tool === "text" ? "text" : "crosshair";
};
