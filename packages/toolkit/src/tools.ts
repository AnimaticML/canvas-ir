// Drawing tools: pen, rectangle, ellipse, text and arrow. Each records a new group
// through a RecordingContext and hands it to the board, which swaps it into the
// scene; while drawing, a preview goes on the overlay. Corners snap to the
// board like a drag does. Text is typed into the hidden textarea every text
// field shares and drawn on the overlay as it is typed. An arrow is drawn from one
// thing to another and holds on to both (the board draws it; see connectors.ts).
import { textSink } from "./controls";
import type { TextInput } from "./controls";
import type { Matrix2D, Point, RecordingContextOptions, Scene, RecordingContext } from "canvas-ir";
import {
  penStroke,
  previewArrow,
  previewHeld,
  previewMark,
  previewPen,
  previewShape,
  previewText,
  recordPen,
  recordShape,
  recordText,
} from "./tool-drawing";
import type { Corners, Editor, Overlay, Style } from "./tool-drawing";

export type { Style } from "./tool-drawing";

export type ToolName = "select" | "pen" | "rect" | "ellipse" | "text" | "arrow";

export interface ToolHost {
  readonly scene: () => Scene;
  readonly toWorld: (screen: Point) => Point;
  /** World units per screen pixel, for tolerances that should feel the same at any zoom. */
  readonly pixel: () => number;
  /** A snapped point near `world`, or null; `kind` is shown on the board. */
  readonly snap: (world: Point) => { point: Point; kind: string } | null;
  /** What an arrow's end would hold at a point on the screen, by the key the board knows it by; null over empty board. */
  readonly keyAt: (screen: Point) => string | null;
  /** The box of what a key names, to show what an arrow's end will hold. */
  readonly boxOf: (key: string) => { x: number; y: number; width: number; height: number } | null;
  /** Puts an arrow on the board, its ends held on to what they were drawn from and to, or loose. */
  readonly connect: (
    from: { key: string | null; point: Point },
    to: { key: string | null; point: Point },
  ) => void;
  /** Puts a newly recorded group on the board. */
  readonly commit: (id: string, draw: (ctx: RecordingContext) => void) => void;
  readonly recorder: RecordingContextOptions;
  readonly stage: HTMLElement;
  readonly redraw: () => void;
  /** Where the text tool takes typing from. Default the shared `textSink()`. */
  readonly text?: () => TextInput;
  readonly log: (line: string) => void;
}

let count = 0;

/** Drawings get ids no earlier visit's drawings, kept on the board, already have. */
const nextId = (kind: string): string =>
  `drawn-${kind}-${Date.now().toString(36)}-${String(count++)}`;

export class Tools {
  current: ToolName = "select";

  readonly style: Style = { fill: "#fde68a", stroke: "#1f2937", lineWidth: 3 };

  private points: Point[] = [];

  private from: Point | null = null;

  private to: Point | null = null;

  private square = false;

  /** The snap shown while drawing. */
  mark: { point: Point; kind: string } | null = null;

  /** An arrow being drawn: what its tail holds, and what the pointer is over now. */
  private link: { from: string | null; over: string | null } | null = null;

  /** Text being typed: where, what so far, and the caret. */
  private editor: Editor | null = null;

  constructor(private readonly host: ToolHost) {}

  private get input(): TextInput {
    return this.host.text?.() ?? textSink();
  }

  /** Whether a press is being turned into a shape. */
  get drawing(): boolean {
    return this.from !== null;
  }

  /** Whether the tool takes this pointer press (anything but select does). */
  down(screen: Point, shift: boolean): boolean {
    if (this.current === "select") {
      return false;
    }
    const point = this.place(screen);
    if (this.current === "text") {
      this.openEditor(screen, point);
      return true;
    }
    if (this.current === "arrow") {
      const key = this.host.keyAt(screen);
      this.link = { from: key, over: key };
      this.mark = null;
      const world = this.host.toWorld(screen);
      this.from = world;
      this.to = world;
      this.host.redraw();
      return true;
    }
    this.from = point;
    this.to = point;
    this.points = [point];
    this.square = shift;
    this.host.redraw();
    return true;
  }

  move(screen: Point, shift: boolean): void {
    if (!this.from) {
      return;
    }
    this.square = shift;
    if (this.current === "pen") {
      this.points.push(this.host.toWorld(screen));
      this.mark = null;
    } else if (this.link) {
      this.to = this.host.toWorld(screen);
      this.link.over = this.host.keyAt(screen);
    } else {
      this.to = this.place(screen);
    }
    this.host.redraw();
  }

  up(): void {
    const from = this.from;
    if (!from) {
      return;
    }
    const to = this.to ?? from;
    const points = this.points;
    const link = this.link;
    this.link = null;
    this.from = null;
    this.to = null;
    this.points = [];
    if (link) {
      this.connect(link, { from, to });
      return;
    }
    this.mark = null;
    if (this.current === "pen") {
      this.commitPen(points);
    } else {
      this.commitShape({ from, to: this.box(from, to) });
    }
  }

  /** An arrow between its ends; a press without a drag, or one that ends on what it began on, draws nothing. */
  private connect(link: { from: string | null; over: string | null }, ends: Corners): void {
    const { from, to } = ends;
    const onItself = link.from !== null && link.from === link.over;
    if (onItself || Math.hypot(to.x - from.x, to.y - from.y) < 8 * this.host.pixel()) {
      this.host.redraw();
      return;
    }
    this.host.connect({ key: link.from, point: from }, { key: link.over, point: to });
  }

  private commitPen(points: readonly Point[]): void {
    if (points.length < 2) {
      this.host.redraw();
      return;
    }
    const { simple, pieces } = penStroke(points, this.host.pixel());
    const style = { ...this.style };
    this.host.commit(nextId("pen"), (ctx) => {
      recordPen(ctx, pieces, style);
    });
    this.host.log(
      `pen: ${String(points.length)} points, simplified to ${String(simple.length)}, fitted with ${String(pieces.length)} curves`,
    );
  }

  private commitShape(corners: Corners): void {
    const { from, to } = corners;
    const shape = {
      round: this.current !== "rect",
      x: Math.min(from.x, to.x),
      y: Math.min(from.y, to.y),
      w: Math.abs(to.x - from.x),
      h: Math.abs(to.y - from.y),
    };
    if (shape.w < 1 && shape.h < 1) {
      this.host.redraw();
      return;
    }
    const style = { ...this.style };
    this.host.commit(nextId(this.current), (ctx) => {
      recordShape(ctx, shape, style);
    });
    this.host.log(`${this.current} ${shape.w.toFixed(0)} × ${shape.h.toFixed(0)}`);
  }

  /** The preview, in device pixels on the overlay. */
  preview(ctx: CanvasRenderingContext2D, device: Matrix2D, dpr: number): void {
    const overlay: Overlay = { ctx, device, dpr };
    const { from, to, link } = this;
    if (link && from && to) {
      this.previewLink(overlay, link, { from, to });
    }
    this.previewDrawing(overlay);
    if (this.editor) {
      previewText(overlay, this.editor, this.style.stroke);
    }
    if (this.mark) {
      previewMark(overlay, this.mark.point);
    }
  }

  /** A pen stroke, rectangle or ellipse being drawn. */
  private previewDrawing(overlay: Overlay): void {
    const { from, to } = this;
    if (this.current === "pen" && this.points.length > 1) {
      previewPen(overlay, this.points, this.style);
    } else if (from && to && (this.current === "rect" || this.current === "ellipse")) {
      const round = this.current === "ellipse";
      previewShape(overlay, { from, to: this.box(from, to), round }, this.style);
    }
  }

  /** What each end of an arrow being drawn will hold, outlined, and a dashed line between its ends. */
  private previewLink(
    overlay: Overlay,
    link: { from: string | null; over: string | null },
    ends: Corners,
  ): void {
    for (const key of [link.from, link.over]) {
      const box = key ? this.host.boxOf(key) : null;
      if (box) {
        previewHeld(overlay, box);
      }
    }
    previewArrow(overlay, ends, this.style.stroke);
  }

  cancel(): void {
    this.link = null;
    this.from = null;
    this.to = null;
    this.points = [];
    this.mark = null;
    if (this.editor) {
      this.input.release();
    }
  }

  /** The pointer in world space, snapped to the board when something is near. */
  private place(screen: Point): Point {
    const world = this.host.toWorld(screen);
    this.mark = this.host.snap(world);
    return this.mark?.point ?? world;
  }

  /** With Shift held, a square or circle. */
  private box(from: Point, to: Point): Point {
    if (!this.square) {
      return to;
    }
    const side = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
    return {
      x: from.x + Math.sign(to.x - from.x || 1) * side,
      y: from.y + Math.sign(to.y - from.y || 1) * side,
    };
  }

  private openEditor(screen: Point, world: Point): void {
    const editor = { world, value: "", caret: 0, keep: true };
    const box = this.host.stage.getBoundingClientRect();
    this.editor = editor;
    this.input.take(
      "",
      { x: box.left + screen.x, y: box.top + screen.y },
      {
        onInput: (value, caret) => {
          editor.value = value;
          editor.caret = caret;
          this.host.redraw();
        },
        // Enter ends the text (Shift+Enter starts a line); Escape drops it.
        onKey: (event) => {
          const ends = event.key === "Enter" && !event.shiftKey;
          const drops = event.key === "Escape";
          if (drops) {
            editor.keep = false;
          }
          if (ends || drops) {
            this.input.release();
          }
          return ends || drops;
        },
        onBlur: () => {
          this.finishText(editor);
        },
      },
    );
  }

  /** The typing stopped: what was typed goes on the board, unless it was dropped or is empty. */
  private finishText(editor: Editor & { keep: boolean }): void {
    if (this.editor !== editor) {
      return;
    }
    this.editor = null;
    this.host.redraw();
    const text = editor.value.trimEnd();
    if (!editor.keep || text === "") {
      return;
    }
    const lines = text.split("\n");
    const color = this.style.stroke;
    this.host.commit(nextId("text"), (ctx) => {
      recordText(ctx, lines, { world: editor.world, color });
    });
    const more = lines.length > 1 ? ` and ${String(lines.length - 1)} more lines` : "";
    this.host.log(`text "${String(lines[0])}"${more}`);
  }
}
