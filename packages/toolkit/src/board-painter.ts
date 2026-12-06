// How a board is drawn: once a frame, at most, its canvases sized to the part of the page shown, the scene redrawn
// where it changed (or painted by the host), and the overlay's marks redrawn whole.
import { Renderer, multiply } from "canvas-ir";
import type { AccessibilityLayer, Matrix2D, RenderStats, Scene } from "canvas-ir";
import { drawOverlay } from "./board-overlay";
import { systemTheme } from "./theme";
import type { Palette } from "./theme";
import type { Pointing } from "./board-pointer";
import type { BoardEvents, BoardHooks, BoardOptions, DrawPart } from "./board-types";
import type { CardLayer } from "./cards";

/** What a board's painter draws: its scene, view and marks, the part of the page asked for, and its hooks. */
export interface PainterHost {
  readonly options: BoardOptions;
  readonly scene: Scene;
  readonly view: Matrix2D;
  readonly part: DrawPart | null;
  drawnPart: DrawPart | null;
  readonly cards: CardLayer | undefined;
  readonly hooks: BoardHooks;
  readonly selected: readonly string[];
  readonly pointing: Pointing;
  readonly tools: { preview(ctx: CanvasRenderingContext2D, device: Matrix2D, ui: number): void };
  reconnect(): void;
  emit<K extends keyof BoardEvents>(name: K, ...args: BoardEvents[K]): void;
}

/** Sizes a canvas to a part of the page at a pixel ratio, when it isn't already. */
const fit = (canvas: HTMLCanvasElement, part: DrawPart) => {
  const width = Math.round(part.width * part.scale);
  const height = Math.round(part.height * part.scale);
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
};

/** A canvas's 2D context, which a board's canvases always have. */
export const context2d = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("The board's canvas has no 2D context");
  }
  return ctx;
};

const IDLE: RenderStats = { mode: "idle", ops: 0, rects: [] };

export class BoardPainter {
  renderer: Renderer;

  private readonly ctx: CanvasRenderingContext2D;

  private readonly overlay: CanvasRenderingContext2D;

  private frame = 0;

  private viewKey = "";

  private stepped = false;

  private disposed = false;

  private colors: Palette;

  private readonly offTheme: () => void;

  constructor(
    private readonly board: PainterHost,
    private readonly a11y: AccessibilityLayer,
  ) {
    this.ctx = context2d(board.options.canvas);
    this.overlay = context2d(board.options.overlay);
    this.renderer = this.makeRenderer();
    const theme = board.options.theme ?? systemTheme();
    this.colors = theme.colors();
    this.offTheme = theme.subscribe(() => {
      this.colors = theme.colors();
      this.render();
    });
  }

  /** Makes the renderer again, for the board's scene or for new options, and draws everything at the next frame. */
  reset(): void {
    this.renderer.dispose();
    this.renderer = this.makeRenderer();
    this.viewKey = "";
  }

  /** Draws the board at the next frame, once however many changes come before it. */
  render(): void {
    if (!this.frame && !this.disposed) {
      this.frame = requestAnimationFrame(() => {
        this.draw();
      });
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
    }
    this.frame = 0;
    this.offTheme();
    this.a11y.dispose();
    this.renderer.dispose();
  }

  private makeRenderer(): Renderer {
    return new Renderer(this.board.scene, this.ctx, this.board.options.renderer?.() ?? {});
  }

  private draw(): void {
    const { board } = this;
    // Arrows follow what they hold before the frame is drawn.
    board.reconnect();
    board.hooks.beforeDraw?.();
    this.frame = 0;
    const { canvas, overlay, stage } = board.options;
    const { width, height } = stage.getBoundingClientRect();
    const part = board.part ?? { x: 0, y: 0, width, height, scale: window.devicePixelRatio || 1 };
    const dpr = part.scale;
    for (const each of [canvas, board.cards?.canvas, overlay]) {
      if (each) {
        fit(each, part);
      }
    }
    board.drawnPart = part;
    const device = multiply(
      { a: dpr, b: 0, c: 0, d: dpr, e: -part.x * dpr, f: -part.y * dpr },
      board.view,
    );
    this.setDevice(device);
    this.paint(device);
    // Outlines and marks are as thin on the host's screen as on this one: canvas pixels per pixel of whoever is looking.
    this.drawMarks({ device, view: part.ui ?? dpr, part });
  }

  /** The board redraws only what changed since the last frame; a new view or size is set on all that draws. */
  private setDevice(device: Matrix2D): void {
    const { canvas } = this.board.options;
    const key = `${String(canvas.width)}x${String(canvas.height)} ${Object.values(device).join(",")}`;
    if (key !== this.viewKey) {
      this.renderer.setView(device, canvas.width, canvas.height);
      this.a11y.setView(this.board.view);
      this.board.cards?.setView(this.board.view, device);
      this.viewKey = key;
    }
  }

  /** The board's drawing: the host's, when it paints it itself, or what changed of the scene. */
  private paint(device: Matrix2D): void {
    const start = performance.now();
    if (this.board.hooks.paint?.(this.ctx, device)) {
      this.stepped = true;
    } else if (this.stepped) {
      this.stepped = false;
      this.renderer.invalidate();
    }
    const stats = this.stepped ? IDLE : this.renderer.render();
    if (stats.mode !== "idle") {
      this.board.emit("drawn", stats, performance.now() - start);
    }
  }

  /** Outlines, the lasso, the host's and the tools' marks, the snap mark and the tooltip, on the overlay. */
  private drawMarks(frame: { device: Matrix2D; view: number; part: DrawPart }): void {
    const { board } = this;
    const { pointing } = board;
    drawOverlay(this.overlay, frame, {
      scene: board.scene,
      hover: pointing.hover,
      selection: board.selected,
      lasso: pointing.lasso,
      snapMark: pointing.snapMark,
      tip: pointing.tip,
      colors: this.colors,
      more: (ctx) => {
        board.hooks.overlay?.(ctx, frame.device, frame.view);
        board.tools.preview(ctx, frame.device, frame.view);
      },
    });
  }
}
