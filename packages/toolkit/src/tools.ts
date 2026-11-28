// Drawing tools: pen, rectangle, ellipse, text and arrow. Each records a new group
// through a RecordingContext and hands it to the board, which swaps it into the
// scene; while drawing, a preview goes on the overlay. Corners snap to the
// board like a drag does. Text is typed into the hidden textarea every text
// field shares and drawn on the overlay as it is typed. An arrow is drawn from one
// thing to another and holds on to both (the board draws it; see connectors.ts).
import { textSink } from "./controls";
import type { TextInput } from "./controls";
import { applyToPoint, fitCurve, simplifyPolyline, traceCurve } from "canvas-ir";
import type { Matrix2D, Point, RecordingContextOptions, Scene, RecordingContext } from "canvas-ir";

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

export interface Style {
  fill: string;
  stroke: string;
  lineWidth: number;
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
  private editor: { world: Point; value: string; caret: number } | null = null;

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
    if (!this.from) {
      return;
    }
    if (this.link) {
      const link = this.link;
      const pointA = this.from;
      const pointB = this.to ?? pointA;
      this.link = null;
      this.from = null;
      this.to = null;
      // A press without a drag, or one that ends on what it began on, draws nothing.
      if (
        (link.from !== null && link.from === link.over) ||
        Math.hypot(pointB.x - pointA.x, pointB.y - pointA.y) < 8 * this.host.pixel()
      ) {
        this.host.redraw();
        return;
      }
      this.host.connect({ key: link.from, point: pointA }, { key: link.over, point: pointB });
      return;
    }
    const from = this.from;
    const to = this.box(from, this.to ?? from);
    const points = this.points;
    this.from = null;
    this.to = null;
    this.points = [];
    this.mark = null;
    const id = nextId(this.current);
    const { fill, stroke, lineWidth } = this.style;
    if (this.current === "pen") {
      if (points.length < 2) {
        this.host.redraw();
        return;
      }
      // Thin the freehand points, then fit as few curves as stay within a screen pixel or so.
      const pixelX = this.host.pixel();
      const simple = simplifyPolyline(points, 0.6 * pixelX);
      const pieces = fitCurve(simple, 1.2 * pixelX, { cornerAngle: 70 });
      this.host.commit(id, (ctx) => {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lineWidth;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.beginPath();
        traceCurve(ctx, pieces);
        ctx.stroke();
      });
      this.host.log(
        `pen: ${String(points.length)} points, simplified to ${String(simple.length)}, fitted with ${String(pieces.length)} curves`,
      );
      return;
    }
    const x = Math.min(from.x, to.x);
    const y = Math.min(from.y, to.y);
    const w = Math.abs(to.x - from.x);
    const h = Math.abs(to.y - from.y);
    if (w < 1 && h < 1) {
      this.host.redraw();
      return;
    }
    this.host.commit(id, (ctx) => {
      ctx.fillStyle = fill;
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      if (this.current === "rect") {
        ctx.rect(x, y, w, h);
      } else {
        ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
    });
    this.host.log(`${this.current} ${w.toFixed(0)} × ${h.toFixed(0)}`);
  }

  /** The preview, in device pixels on the overlay. */
  preview(ctx: CanvasRenderingContext2D, device: Matrix2D, dpr: number): void {
    if (this.link && this.from && this.to) {
      // What each end will hold, outlined, and a dashed line between the ends.
      for (const key of [this.link.from, this.link.over]) {
        const box = key ? this.host.boxOf(key) : null;
        if (!box) {
          continue;
        }
        const pointPP = applyToPoint(device, box.x, box.y);
        const pointQ3 = applyToPoint(device, box.x + box.width, box.y + box.height);
        ctx.strokeStyle = "#2563eb";
        ctx.lineWidth = 2 * dpr;
        ctx.setLineDash([]);
        ctx.strokeRect(pointPP.x, pointPP.y, pointQ3.x - pointPP.x, pointQ3.y - pointPP.y);
      }
      const pointAA = applyToPoint(device, this.from.x, this.from.y);
      const pointBB = applyToPoint(device, this.to.x, this.to.y);
      ctx.strokeStyle = this.style.stroke;
      ctx.lineWidth = 3 * dpr;
      ctx.setLineDash([8 * dpr, 6 * dpr]);
      ctx.beginPath();
      ctx.moveTo(pointAA.x, pointAA.y);
      ctx.lineTo(pointBB.x, pointBB.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (this.current === "pen" && this.points.length > 1) {
      ctx.strokeStyle = this.style.stroke;
      ctx.lineWidth = this.style.lineWidth * Math.hypot(device.a, device.b);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.beginPath();
      for (const pointP of this.points) {
        const pointQ2 = applyToPoint(device, pointP.x, pointP.y);
        ctx.lineTo(pointQ2.x, pointQ2.y);
      }
      ctx.stroke();
    } else if (this.from && this.to && (this.current === "rect" || this.current === "ellipse")) {
      const to = this.box(this.from, this.to);
      const pointA = applyToPoint(device, this.from.x, this.from.y);
      const pointB = applyToPoint(device, to.x, to.y);
      ctx.fillStyle = this.style.fill;
      ctx.strokeStyle = this.style.stroke;
      ctx.lineWidth = this.style.lineWidth * Math.hypot(device.a, device.b);
      ctx.globalAlpha = 0.7;
      ctx.beginPath();
      if (this.current === "rect") {
        ctx.rect(pointA.x, pointA.y, pointB.x - pointA.x, pointB.y - pointA.y);
      } else {
        ctx.ellipse(
          (pointA.x + pointB.x) / 2,
          (pointA.y + pointB.y) / 2,
          Math.abs(pointB.x - pointA.x) / 2,
          Math.abs(pointB.y - pointA.y) / 2,
          0,
          0,
          Math.PI * 2,
        );
      }
      ctx.fill();
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (this.editor) {
      // The text as it will be drawn, with a caret and a dashed box around it.
      const { world, value, caret } = this.editor;
      const k = Math.hypot(device.a, device.b);
      const pointQQ = applyToPoint(device, world.x, world.y);
      ctx.font = `${String(18 * k)}px system-ui, sans-serif`;
      ctx.textBaseline = "top";
      const lines = value === "" ? [""] : value.split("\n");
      const width = Math.max(160 * k, ...lines.map((text) => ctx.measureText(text).width + 8 * k));
      ctx.setLineDash([4 * dpr, 3 * dpr]);
      ctx.strokeStyle = "#2563eb";
      ctx.lineWidth = dpr;
      ctx.strokeRect(pointQQ.x - 4 * k, pointQQ.y - 4 * k, width, lines.length * 24 * k + 4 * k);
      ctx.setLineDash([]);
      ctx.fillStyle = value === "" ? "#94a3b8" : this.style.stroke;
      if (value === "") {
        ctx.fillText("Type, then Enter", pointQQ.x, pointQQ.y);
      } else {
        lines.forEach((line, i) => {
          ctx.fillText(line, pointQQ.x, pointQQ.y + i * 24 * k);
        });
      }
      const before = value.slice(0, caret).split("\n");
      const row = before.length - 1;
      const centerX = pointQQ.x + (value === "" ? 0 : ctx.measureText(before.at(-1)!).width);
      ctx.fillStyle = "#2563eb";
      ctx.fillRect(centerX, pointQQ.y + row * 24 * k, 1.5 * dpr, 20 * k);
    }
    if (this.mark) {
      const pointQ = applyToPoint(device, this.mark.point.x, this.mark.point.y);
      const amount = 5 * dpr;
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = 1.5 * dpr;
      ctx.strokeRect(pointQ.x - amount, pointQ.y - amount, 2 * amount, 2 * amount);
    }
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
    const editor = { world, value: "", caret: 0 };
    let keep = true;
    const finish = (): void => {
      if (this.editor !== editor) {
        return;
      }
      this.editor = null;
      this.host.redraw();
      const text = editor.value.trimEnd();
      if (!keep || text === "") {
        return;
      }
      const lines = text.split("\n");
      const id = nextId("text");
      this.host.commit(id, (ctx) => {
        ctx.font = "18px system-ui, sans-serif";
        ctx.fillStyle = this.style.stroke;
        ctx.textBaseline = "top";
        lines.forEach((line, i) => {
          ctx.fillText(line, world.x, world.y + i * 24);
        });
      });
      this.host.log(
        `text "${String(lines[0])}"${lines.length > 1 ? ` and ${String(lines.length - 1)} more lines` : ""}`,
      );
    };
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
          if (event.key === "Enter" && !event.shiftKey) {
            this.input.release();
            return true;
          }
          if (event.key === "Escape") {
            keep = false;
            this.input.release();
            return true;
          }
          return false;
        },
        onBlur: finish,
      },
    );
  }
}
