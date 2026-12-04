// What a board is given and what it tells: its options, the host's hooks, the events anyone can listen for, and the
// snap settings and part of the page it draws.
import type {
  AccessibleNode,
  EventRouter,
  Matrix2D,
  Point,
  RecordingContextOptions,
  Rect,
  RendererOptions,
  RenderStats,
  RouterEvent,
  Scene,
  SnapKind,
} from "canvas-ir";
import type { CardLayer } from "./cards";
import type { ConnectorStyle } from "./connectors";
import type { TextInput, Theme } from "./controls";
import type { ToolName } from "./tools";

/** How the board snaps a dragged thing or a tool's point, read each time it does. */
export interface SnapSettings {
  readonly on: boolean;
  /** In screen pixels. */
  readonly radius: number;
  readonly kinds: readonly SnapKind[];
  /** Whether text is something to snap to. */
  readonly text: boolean;
}

/**
 * The part of the page to draw, in CSS pixels, and canvas pixels per CSS pixel: for a host showing the board on a 3D
 * screen, which wants only that part, as sharp as its view of it needs. `ui` is canvas pixels per pixel of whoever is
 * looking, for outlines and marks. Null draws the whole board at the device's ratio.
 */
export interface DrawPart {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly scale: number;
  readonly ui?: number;
}

/** Something the host drags itself, as a simulated body follows the pointer: the board hands it the drag's points. */
export interface Grab {
  drag(world: Point): void;
  end(): void;
}

export interface BoardHooks {
  /** A new scene was wired: bind what else listens to it, such as content with its own handlers. */
  bound?(scene: Scene, router: EventRouter): void;
  /** Called before each frame: what must be in the scene for it, such as content that records lazily. */
  beforeDraw?(): void;
  /** Draws the board itself instead of the renderer, as a debugger stepping through ops does; true when it did. */
  paint?(ctx: CanvasRenderingContext2D, device: Matrix2D): boolean;
  /** What a frame drew, and how long it took. */
  drawn?(stats: RenderStats, ms: number): void;
  /** Draws more on the overlay, above the outlines and marks, in device pixels. */
  overlay?(ctx: CanvasRenderingContext2D, device: Matrix2D, ui: number): void;
  /** The view moved: anything keeping its own copy of it follows. */
  viewChanged?(view: Matrix2D): void;

  /** A press on something the host drags itself (a body in a simulation); null to let the board drag it. */
  grab?(e: RouterEvent): Grab | null;
  /** What moves with these, such as a window's frame and everything it holds. Default the ids themselves. */
  expand?(ids: readonly string[]): string[];
  /** What a snap must not land on while these are dragged, besides themselves: what moves along with them, such as text laid out around them. */
  following?(ids: readonly string[]): string[];
  /** One step of a drag moved this by (dx, dy): what depends on it follows, such as text laid out around it. */
  moved?(id: string, dx: number, dy: number): void;
  /** Something changed on the board that the host keeps: a drag ended, a drawing or arrow was added, things were deleted. */
  changed?(what: {
    readonly kind: "moved" | "drawn" | "connected" | "removed";
    readonly ids: readonly string[];
  }): void;
  /** These were deleted; the board has taken them out of the scene. */
  removed?(ids: readonly string[]): void;
  /** The selection changed. */
  selected?(ids: readonly string[]): void;
  /** The pointer entered something on the board. */
  enter?(e: RouterEvent): void;
  /** Text to show beside the pointer over what is under it, as a chart's datum; null for none. */
  tooltip?(world: Point, path: readonly string[]): string | null;
  /** What an arrow's end would hold at a screen point; undefined to let the board say (`board:<outermost group>`). */
  keyAt?(screen: Point): string | null | undefined;
  /** The box of what an end's key holds; undefined to let the board say, for `board:` keys. */
  boxOf?(key: string): Rect | null | undefined;
  /** An op recorded on the board came from this source code, for a debugger. */
  recorded?(opId: string, source: string): void;
  /** The current tool changed. */
  tool?(name: ToolName): void;
  /** Handles accessibility activation by ID. Return true when the host handled it. */
  activate?(id: string): boolean;
  /** The accessibility mirror's tree changed. */
  mirror?(tree: readonly AccessibleNode[]): void;
  log?(line: string): void;
}

/** What anyone on the page can listen for, besides the host's hooks: an inspector card, a log. */
export interface BoardEvents {
  selected: [ids: readonly string[]];
  drawn: [stats: RenderStats, ms: number];
  mirror: [tree: readonly AccessibleNode[]];
  log: [line: string];
  tool: [name: ToolName];
  changed: [
    what: {
      readonly kind: "moved" | "drawn" | "connected" | "removed";
      readonly ids: readonly string[];
    },
  ];
}

export interface BoardOptions {
  /** What the canvases fill, and where the mirror and the text tool's field go. */
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** Where outlines, marks and previews are drawn, over the board and its cards. */
  readonly overlay: HTMLCanvasElement;
  /** Cards over the board: they get the pointer where they are. */
  readonly cards?: CardLayer;
  readonly recorder?: RecordingContextOptions;
  /** The renderer's options, read each time it is made (`resetRenderer`). */
  readonly renderer?: () => RendererOptions;
  readonly snap?: () => SnapSettings;
  /** Keys that choose a tool. Default V, P, R, O, T and A. */
  readonly toolKeys?: Readonly<Record<string, ToolName>>;
  /** Where the text tool takes typing from. Default the cards' text input, or the shared `textSink()`. */
  readonly text?: TextInput;
  /** Where the outlines' colors come from (accent and hover). Default the page's `--accent` and `--hover`. */
  readonly theme?: Theme;
  /** How the arrows the arrow tool draws look; omitted, hand-drawn. */
  readonly connectorStyle?: ConnectorStyle;
  /** Where the board listens for its keys. Default the window. */
  readonly keys?: Pick<Window, "addEventListener" | "removeEventListener">;
  readonly hooks?: BoardHooks;
}

export const TOOL_KEYS: Readonly<Record<string, ToolName>> = {
  v: "select",
  p: "pen",
  r: "rect",
  o: "ellipse",
  t: "text",
  a: "arrow",
};

export const SNAP_DEFAULT: SnapSettings = {
  on: true,
  radius: 8,
  kinds: ["vertex", "intersection", "center", "midpoint", "extreme", "baseline", "bounds", "path"],
  text: false,
};

export type Modifiers = { altKey: boolean; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean };

/** What anything changed on the board was: moved, drawn, connected or removed, and which things. */
export type Change = BoardEvents["changed"][0];
