// What happened live with the other camera's calibration over a replayed take (LiveEvent in packages/motion), under
// the timeline: how well the calibration fit (green) and how far the other camera's views lagged (orange), with a tick
// where a calibration was taken (blue), turned down (grey) or redone (red), and red bands where its views paused.
// Pressing or dragging on it scrubs the take, like the timeline.
import { scrubber } from "@canvas-ir/toolkit";
import type { Playback } from "@canvas-ir/toolkit";
import type { RecordingContext } from "canvas-ir";
import type { LiveEvent, LiveState } from "@canvas-ir/motion";
import { Canvas2D } from "./views";

const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

/** The lag at the chart's top, in ms. */
const LAG_TOP = 500;

const LEFT = 96;

const RIGHT = 12;

const TOP = 20;

const BOTTOM = 16;

const TICK_COLORS: Partial<Record<LiveEvent["kind"], string>> = {
  rig: "#2563eb",
  "turned down": "#94a3b8",
  dropped: "#dc2626",
};

interface ChartState {
  events: readonly LiveEvent[];
  duration: number;
}

/** The share of moments whose calibration fit, and the lag behind the other camera's views, as lines of [t, value]. */
export const liveLines = (
  events: readonly LiveEvent[],
): { fit: [number, number][]; lag: [number, number][] } => {
  const states = events.filter((event): event is LiveState => event.kind === "state");
  return {
    fit: states.filter((state) => state.rig).map((state) => [state.t, state.fit]),
    lag: states.map((state) => [state.t, Math.min(LAG_TOP, state.age + state.ahead)]),
  };
};

/** A short account of the log, for beside the chart: how often the calibration was taken, redone and turned down. */
export const liveSummary = (events: readonly LiveEvent[]): string => {
  const count = (kind: LiveEvent["kind"]) => events.filter((event) => event.kind === kind).length;
  return `${String(count("rig"))} taken, ${String(count("dropped"))} redone, ${String(count("turned down"))} turned down, ${String(count("gap"))} pauses`;
};

export class LiveChart {
  private readonly c: Canvas2D;

  private readonly chart;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    playback: Playback,
  ) {
    // Resizing redraws both, and may happen before the constructor is done.
    let made: Canvas2D | null = null;
    this.c = new Canvas2D(canvas, () => {
      made?.ui.get("live")?.redraw();
      made?.ui.get("live-scrub")?.redraw();
    });
    made = this.c;
    this.chart = this.c.ui.mount<ChartState>({
      id: "live",
      state: { events: [], duration: 0 },
      draw: (ctx, state) => {
        this.draw(ctx, state);
      },
    });
    const scrub = this.c.ui.mount(
      scrubber({
        id: "live-scrub",
        playback,
        label: "Take time, by the calibration log",
        timeAt: (event) =>
          Math.max(0, Math.min(1, (event.point.x - LEFT) / this.width)) * playback.duration,
        draw: (ctx, state) => {
          this.drawHead(ctx, state.duration ? state.t / state.duration : 0);
        },
      }),
    );
    playback.onChange((t, playing) => {
      scrub.setState({ t, duration: playback.duration, playing });
    });
  }

  private get width(): number {
    return Math.max(0, this.c.width - LEFT - RIGHT);
  }

  /** Shows the log of a take's other camera, or hides the chart when there is none. */
  show(events: readonly LiveEvent[] | undefined, duration: number): void {
    this.canvas.hidden = !events?.length;
    this.chart.setState({ events: events ?? [], duration });
  }

  private x(t: number, duration: number): number {
    return LEFT + (Math.max(0, Math.min(t, duration)) / duration) * this.width;
  }

  private draw(ctx: RecordingContext, chart: ChartState): void {
    const height = this.c.height - TOP - BOTTOM;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, this.c.width, this.c.height);
    ctx.font = `12px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#475569";
    ctx.fillText("Calibration", 8, TOP + height / 2);
    ctx.fillText(liveSummary(chart.events), LEFT, 9);
    ctx.fillStyle = "#f1f5f9";
    ctx.fillRect(LEFT, TOP, this.width, height);
    if (!chart.duration) {
      return;
    }
    this.drawMarks(ctx, chart, height);
    const { fit, lag } = liveLines(chart.events);
    this.line(ctx, { points: fit, top: 1, color: "#10b981", duration: chart.duration }, height);
    this.line(
      ctx,
      { points: lag, top: LAG_TOP, color: "#f59e0b", duration: chart.duration },
      height,
    );
  }

  private drawMarks(ctx: RecordingContext, chart: ChartState, height: number): void {
    for (const event of chart.events) {
      const x = this.x(event.t, chart.duration);
      if (event.kind === "gap") {
        ctx.fillStyle = "rgba(220, 38, 38, 0.2)";
        const from = this.x(event.t - event.ms, chart.duration);
        ctx.fillRect(from, TOP, Math.max(1, x - from), height);
        continue;
      }
      const color = TICK_COLORS[event.kind];
      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(x - 1, TOP, 2, height);
      }
    }
  }

  private line(
    ctx: RecordingContext,
    line: { points: readonly [number, number][]; top: number; color: string; duration: number },
    height: number,
  ): void {
    ctx.strokeStyle = line.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    line.points.forEach(([t, value], i) => {
      const x = this.x(t, line.duration);
      const y = TOP + height * (1 - value / line.top);
      if (i === 0) {
        ctx.moveTo(x, y);
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
  }

  private drawHead(ctx: RecordingContext, share: number): void {
    ctx.beginGroup({ id: "live-area", meta: { hitArea: true } });
    ctx.fillStyle = "rgba(0,0,0,0)";
    ctx.fillRect(LEFT, TOP, this.width, this.c.height - TOP - BOTTOM);
    ctx.endGroup();
    const x = LEFT + share * this.width;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, TOP);
    ctx.lineTo(x, this.c.height - BOTTOM);
    ctx.stroke();
    ctx.font = `11px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#475569";
    ctx.fillText(
      `fit (green, 0 to 1), lag (orange, 0 to ${String(LAG_TOP)} ms)`,
      LEFT,
      this.c.height - 7,
    );
  }
}
