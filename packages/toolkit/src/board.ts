// A board: drawings in a scene on a canvas you pan and zoom, picked, outlined, dragged with snapping and lassoed,
// drawn on with the tools, joined by connectors that follow what they hold, with a layer of cards over it and a
// mirror for screen readers, drawn once a frame. What is on it, and what a change means, is the host's: the board tells
// it what moved, what was drawn and what was deleted, and the host keeps it (saves it, records it for undo).
//
// The host owns the scene's content and may swap in a new scene (`setScene`), as the playground does each time it adds
// a sample. Everything that keeps the scene (router, renderer, mirror, components) is wired to it again.
import { Components, EventRouter, IDENTITY, Scene } from "canvas-ir";
import type {
  AccessibilityLayer,
  IRDocument,
  JsonValue,
  Matrix2D,
  Point,
  RecordingContext,
  Rect,
} from "canvas-ir";
import { BoardConnectors } from "./board-connectors";
import type { NewEnd } from "./board-connectors";
import {
  boxIn,
  describe,
  documentOf,
  documentsOf,
  existsIn,
  outerIn,
  recordGroup,
  removeFrom,
  sceneOf,
} from "./board-documents";
import { BoardInput } from "./board-input";
import type { WheelInput } from "./board-input";
import { BoardPainter } from "./board-painter";
import { cursorFor, mirrorFor, pinchFor, toolsFor } from "./board-parts";
import { Pointing, moveThings } from "./board-pointer";
import { SNAP_DEFAULT } from "./board-types";
import type { BoardEvents, BoardHooks, BoardOptions, DrawPart, SnapSettings } from "./board-types";
import { Flights, flight, fitView, homeView } from "./board-view";
import type { CardLayer } from "./cards";
import type { Connector } from "./connectors";
import { textSink } from "./controls";
import type { TextInput } from "./controls";
import type { Gestures } from "./gestures";
import { Emitter } from "./emitter";
import { union } from "./rects";
import type { ToolName, Tools } from "./tools";
import { Viewport } from "./viewport";

export type {
  BoardEvents,
  BoardHooks,
  BoardOptions,
  DrawPart,
  Grab,
  SnapSettings,
} from "./board-types";

/**
 * A board of drawings to pan, zoom, pick, drag, lasso and draw on, with connectors and cards. Its parts (./board-*)
 * reach it through the members marked as theirs.
 */
export class Board {
  scene: Scene;

  router: EventRouter;

  readonly components: Components;

  readonly viewport = new Viewport();

  readonly tools: Tools;

  readonly cards: CardLayer | undefined;

  /** Where the text tool takes typing from. */
  readonly text: TextInput;

  /** The part of the page to draw, for a host showing it on a 3D screen; null for all of it. Set it, then `render`. */
  part: DrawPart | null = null;

  /** The part the last frame drew: what a host showing it reads, since the canvases change size a frame after it asks. */
  drawnPart: DrawPart | null = null;

  /** For the board's parts: the host's hooks, the connectors, the pointer, its input and fingers. */
  readonly hooks: BoardHooks;

  readonly connectors: BoardConnectors;

  readonly pointing: Pointing;

  readonly fingers: Gestures;

  private readonly input: BoardInput;

  private readonly a11y: AccessibilityLayer;

  private readonly painter: BoardPainter;

  private selection: string[] = [];

  /** What `dispose` undoes: every listener and observer the board put on the page. */
  private readonly undo: (() => void)[] = [];

  private disposed = false;

  private readonly events = new Emitter<BoardEvents>();

  private readonly flights = new Flights();

  constructor(readonly options: BoardOptions) {
    this.hooks = options.hooks ?? {};
    this.cards = options.cards;
    this.text = options.text ?? options.cards?.text ?? textSink();
    this.scene = new Scene({ version: 1, ops: [] });
    this.router = new EventRouter(this.scene, { tolerance: 3 });
    this.components = new Components(this.scene, this.router, {
      ...(options.recorder ? { recorder: options.recorder } : {}),
      onChange: () => {
        if (!this.input.overCards) {
          options.canvas.style.cursor = this.cursor();
        }
        this.render();
      },
    });
    this.a11y = mirrorFor(this);
    this.painter = new BoardPainter(this, this.a11y);
    this.tools = toolsFor(this);
    this.fingers = pinchFor(this);
    this.connectors = new BoardConnectors(this);
    this.pointing = new Pointing(this);
    this.input = new BoardInput(this);
    this.viewport.onChange(() => {
      this.viewChanged();
    });
    this.input.listen(options.keys ?? window);
    this.input.observe(options.stage);
    this.wire(false);
  }

  /** World to CSS pixels over the board. */
  get view(): Matrix2D {
    return this.viewport.matrix;
  }

  get selected(): readonly string[] {
    return this.selection;
  }

  get hovered(): string | null {
    return this.pointing.hover;
  }

  /** Whether things on the board are being dragged. */
  get dragActive(): boolean {
    return this.pointing.dragging !== null;
  }

  /** Listens for something the board does; returns what stops listening. */
  on<K extends keyof BoardEvents>(
    name: K,
    listener: (...args: BoardEvents[K]) => void,
  ): () => void {
    return this.events.on(name, listener);
  }

  /** For the board's parts: tells the host's hook and every listener. */
  emit<K extends keyof BoardEvents>(name: K, ...args: BoardEvents[K]): void {
    (this.hooks[name] as ((...a: BoardEvents[K]) => void) | undefined)?.(...args);
    this.events.emit(name, ...args);
  }

  /** What a thing on the board is, for an inspector: its kind, meta, op count, parents and bounds. */
  describe(id: string): string {
    return describe(this.scene, id);
  }

  // ---- The scene ----

  /** Puts a new scene on the board, and wires everything that keeps one to it. */
  setScene(scene: Scene): void {
    this.scene = scene;
    this.wire();
  }

  /** Makes the renderer again, as when its options changed. */
  resetRenderer(): void {
    this.painter.reset();
    this.render();
  }

  /** Records a drawing into a group of its own on the board, replacing any group with that id. */
  drawGroup(
    id: string,
    draw: (c: RecordingContext) => void,
    meta: Record<string, JsonValue> = {},
  ): void {
    recordGroup(this.scene, { id, draw, meta, recorder: this.options.recorder ?? {} }, this.hooks);
  }

  /** The world box around some ops and groups, or of what an arrow's end holds, by its key. */
  boxOf(what: string | readonly string[]): Rect | null {
    return boxIn(this.scene, what, this.hooks);
  }

  /** A group on the board as a document of its own: the group, the groups inside it and their ops, to keep or load again. */
  documentOf(id: string): IRDocument {
    return documentOf(this.scene, id);
  }

  /** The board's outermost groups, each as a document of its own: what a host keeps for undo or saves. */
  documents(): IRDocument[] {
    return documentsOf(this.scene);
  }

  /** Puts a new scene of these documents (as `documents` gave) on the board, with their connectors following again. */
  load(documents: readonly IRDocument[]): void {
    const scene = sceneOf(documents);
    this.selection = this.selection.filter((id) => scene.getGroup(id) !== undefined);
    this.pointing.hover = null;
    this.connectors.clear();
    this.setScene(scene);
    this.adoptConnectors();
    this.emit("selected", this.selection);
  }

  exists(id: string): boolean {
    return existsIn(this.scene, id);
  }

  // ---- Selection ----

  select(ids: readonly string[]): void {
    this.selection = [...ids];
    this.emit("selected", this.selection);
    this.render();
  }

  /** Deletes things from the board, with any component drawn in them. */
  remove(ids: readonly string[]): void {
    if (ids.length === 0) {
      return;
    }
    removeFrom(this.scene, this.components, ids);
    this.pointing.hover = null;
    this.hooks.removed?.(ids);
    this.select(this.selection.filter((id) => this.exists(id)));
    this.emit("changed", { kind: "removed", ids });
  }

  /** Moves things by (dx, dy), with what moves with them. */
  moveBy(ids: readonly string[], dx: number, dy: number): void {
    moveThings(this, ids, { x: dx, y: dy });
    this.render();
  }

  useTool(name: ToolName): void {
    this.tools.cancel();
    this.tools.current = name;
    this.emit("tool", name);
    this.options.canvas.style.cursor = this.cursor();
    this.render();
  }

  // ---- Connectors ----

  /** Draws a connector, from where its ends are now, into its group, and keeps it following what it holds. */
  drawConnector(id: string, connector: Connector): void {
    this.connectors.draw(id, connector);
  }

  /** Starts following the connectors already in the scene, as after it was loaded. */
  adoptConnectors(): void {
    this.connectors.adopt();
  }

  isConnector(id: string): boolean {
    return this.connectors.has(id);
  }

  /** Puts a new arrow on the board from one end to the other, in the tools' stroke color. */
  connect(from: NewEnd, to: NewEnd): void {
    const look = { color: this.tools.style.stroke, style: this.options.connectorStyle };
    const id = this.connectors.connect({ from, to }, look);
    this.select([id]);
    this.emit("log", `arrow from ${from.key ?? "a point"} to ${to.key ?? "a point"}`);
    this.emit("changed", { kind: "connected", ids: [id] });
  }

  /** What an arrow's end would hold at a screen point: the host's key, or the outermost group under it; null over empty board. */
  keyAt(screen: Point): string | null {
    const hooked = this.hooks.keyAt?.(screen);
    if (hooked !== undefined) {
      return hooked;
    }
    const outer = this.outerAt(screen);
    return outer === null || this.connectors.has(outer) ? null : `board:${outer}`;
  }

  /** The outermost group (or ungrouped op) under a screen point, or null. */
  outerAt(screen: Point): string | null {
    return outerIn(this.scene, this.router.toWorld(screen), 4 / this.viewport.zoom);
  }

  /** Draws again every connector whose ends moved; forgets the ones deleted. */
  reconnect(): void {
    this.connectors.follow();
  }

  // ---- The view ----

  setView(next: Matrix2D): void {
    this.viewport.setMatrix(next);
  }

  /** The box of the board's drawing and its cards. */
  contentBox(): Rect | null {
    const ops = this.scene.document.ops.map((op) => this.scene.bounds(op.id) ?? null);
    return union([this.cards?.bounds() ?? null, ...ops]);
  }

  /** The view that shows the whole board, at most at full size. */
  home(): Matrix2D {
    const box = this.contentBox();
    return box ? homeView(box, this.options.stage.getBoundingClientRect()) : IDENTITY;
  }

  /** Glides the view from where it is to `to`, zooming out and back in on the way when the move is long. */
  flyTo(to: Matrix2D): void {
    this.flights.fly(flight(this.view, to, this.options.stage.getBoundingClientRect()), (view) => {
      this.setView(view);
    });
  }

  /** Stops the current view animation at the displayed position. */
  stopFlight(): void {
    this.flights.stop();
  }

  /** Flies to a world rect, fitting it on the screen at most at full size. */
  reveal(box: Rect): void {
    this.flyTo(fitView(box, this.options.stage.getBoundingClientRect(), 120));
  }

  /** Draws the board at the next frame, once however many changes come before it. */
  render(): void {
    this.painter.render();
  }

  /** For the board's parts: how dragged things and tools' points snap, and the cursor for the tool and what's under it. */
  snapSettings(): SnapSettings {
    return this.options.snap?.() ?? SNAP_DEFAULT;
  }

  cursor(): string {
    return cursorFor(this.components.cursor, this.tools.current);
  }

  /** For the board's pointer: what is dragged is drawn on its own over two cached layers, until it is let go. */
  liftDragged(ids: readonly string[]): void {
    this.painter.renderer.lift(ids);
  }

  dropDragged(): void {
    this.painter.renderer.drop();
  }

  /** For the board's input: keeps what takes a listener off again, for `dispose`. */
  track(undo: () => void): void {
    this.undo.push(undo);
  }

  /**
   * Offers a wheel at a screen point to the cards and then to what is on the board (a card or a table that scrolls);
   * true when one kept it, false when it is free to zoom the board.
   */
  wheel(input: WheelInput): boolean {
    return this.input.offer(input);
  }

  /**
   * Takes the board off the page: its listeners on the canvas and the keys, its resize observer, its pending frame and
   * flight, its mirror and its renderer. The cards and the text input are the host's, given to it, and stay.
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.tools.cancel();
    this.text.release();
    for (const listener of this.undo.splice(0)) {
      listener();
    }
    this.flights.stop();
    this.painter.dispose();
    this.events.clear();
  }

  /** Gives the keyboard to the cards, as when one of their controls was focused; or, with false, takes it back. */
  keysToCardsLayer(to = true): void {
    this.input.keysToCards = to;
  }

  /** Tells the board whether the pointer is over the cards, for their cursor. */
  get pointerOverCards(): boolean {
    return this.input.overCards;
  }

  private viewChanged(): void {
    this.router.setView(this.view);
    this.hooks.viewChanged?.(this.view);
    this.render();
  }

  /** Wires the router, renderer, mirror and components to the scene, with the board's selection, drag and keys. */
  private wire(notify = true): void {
    const { scene } = this;
    this.router = new EventRouter(scene, { view: this.view, tolerance: 3 });
    this.a11y.setScene(scene);
    this.painter.reset();
    this.components.bind(scene, this.router);
    this.router.on("*", "wheel", () => {
      this.input.freeWheel();
    });
    this.pointing.bind(this.router);
    if (notify) {
      this.hooks.bound?.(scene, this.router);
    }
    this.render();
  }
}
