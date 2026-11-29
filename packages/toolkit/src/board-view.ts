// Views of the board: one fitting a box on the screen, and a glide from one view to another.
import type { Matrix2D, Rect } from "canvas-ir";

/** The screen's size, in CSS pixels. */
interface Size {
  readonly width: number;
  readonly height: number;
}

/** The view that fits a box on the screen, at most at full size, with a margin around it. */
export const fitView = (box: Rect, screen: Size, margin: number): Matrix2D => {
  const k = Math.min(1, (screen.width - margin) / box.width, (screen.height - margin) / box.height);
  return {
    a: k,
    b: 0,
    c: 0,
    d: k,
    e: screen.width / 2 - k * (box.x + box.width / 2),
    f: screen.height / 2 - k * (box.y + box.height / 2),
  };
};

/** The view that shows a whole board, at most at full size, centred, and no closer than 24 px to the top. */
export const homeView = (box: Rect, screen: Size): Matrix2D => {
  const { width, height } = screen;
  const k = Math.min(1, (width - 48) / box.width, (height - 48) / box.height);
  return {
    a: k,
    b: 0,
    c: 0,
    d: k,
    e: (width - box.width * k) / 2 - box.x * k,
    f: Math.max(24, (height - box.height * k) / 2) - box.y * k,
  };
};

/** A glide between two views: how long it takes, and the view a share of the way along it. */
export interface Flight {
  readonly duration: number;
  at(t: number): Matrix2D;
}

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Glides from one view to another, zooming out and back in on the way when the move is long. */
export const flight = (from: Matrix2D, to: Matrix2D, screen: Size): Flight => {
  const { width, height } = screen;
  // The world points at the center of the screen, and the zooms, at both ends.
  const center = (matrix: Matrix2D) => ({
    x: (width / 2 - matrix.e) / matrix.a,
    y: (height / 2 - matrix.f) / matrix.d,
  });
  const [start, end] = [center(from), center(to)];
  const [zoomFrom, zoomTo] = [Math.log(from.a), Math.log(to.a)];
  // Far apart, the view backs out so both ends are in sight midway.
  const span = Math.hypot(end.x - start.x, end.y - start.y);
  const out = Math.min(
    zoomFrom,
    zoomTo,
    Math.log(Math.max(0.05, Math.min(width, height) / Math.max(1, span * 1.4))),
  );
  const bump = Math.min(zoomFrom, zoomTo) - out;
  return {
    duration: 450 + Math.min(450, span / 8),
    at: (t) => {
      const eased = easeInOut(t);
      const k = Math.exp(zoomFrom + (zoomTo - zoomFrom) * eased - bump * Math.sin(Math.PI * eased));
      const x = start.x + (end.x - start.x) * eased;
      const y = start.y + (end.y - start.y) * eased;
      return { a: k, b: 0, c: 0, d: k, e: width / 2 - k * x, f: height / 2 - k * y };
    },
  };
};

/** Glides of the view, the latest of which runs; a new one, or `stop`, ends the one before. */
export class Flights {
  private run = 0;

  /** Flies along a path, setting the view each frame. */
  fly(path: Flight, set: (view: Matrix2D) => void): void {
    const run = ++this.run;
    const start = performance.now();
    const step = (now: number): void => {
      if (run !== this.run) {
        return;
      }
      const t = Math.min(1, (now - start) / path.duration);
      set(path.at(t));
      if (t < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  }

  stop(): void {
    this.run++;
  }
}
