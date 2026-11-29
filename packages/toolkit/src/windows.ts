// Frames around windows drawn straight on the board: `Windows` puts a frame (`windowFrame`: a title bar and a close
// button) around what a window holds, and moves the frame and all it holds as one.
import type { Components, Rect, Scene } from "canvas-ir";
import { windowFrame } from "./window";

/** A window to frame: its title, what it holds on the board, and what closing it does. */
export interface FramedWindow {
  readonly title: string;
  readonly held: readonly string[];
  readonly close: () => void;
}

/** The smallest box around all the boxes given, or null when there are none. */
const union = (boxes: readonly (Rect | null)[]): Rect | null => {
  const there = boxes.filter((box): box is Rect => box !== null);
  if (!there.length) {
    return null;
  }
  const x = Math.min(...there.map((box) => box.x));
  const y = Math.min(...there.map((box) => box.y));
  const right = Math.max(...there.map((box) => box.x + box.width));
  const bottom = Math.max(...there.map((box) => box.y + box.height));
  return { x, y, width: right - x, height: bottom - y };
};

export interface WindowsOptions {
  /** The board the windows are on: its components (the frames) and its scene (what they hold). Read each time. */
  readonly board: { readonly components: Components; readonly scene: Scene };
  /** Space between a frame and what it holds. Default 16. */
  readonly pad?: number;
  /** A window was closed with its frame's close button. */
  readonly onClose?: (id: string) => void;
  /** Something was moved with a window, by (dx, dy): the host keeps what follows it (arrows, a layout). */
  readonly moved?: (id: string, dx: number, dy: number) => void;
}

/** Frames around windows drawn straight on the board: a title bar and a close button around all a window holds. */
export class Windows {
  private readonly frames = new Map<string, { title: string; held: readonly string[] }>();

  constructor(private readonly options: WindowsOptions) {}

  /** A window's frame group. */
  frameOf(id: string): string {
    return `${id}:window`;
  }

  private exists(x: string): boolean {
    const scene = this.options.board.scene;
    return scene.getGroup(x) !== undefined || scene.get(x) !== undefined;
  }

  /**
   * Puts a frame with the window's title around what it holds, as it is now; its `close` runs when the frame's close
   * button is pressed.
   */
  frame(id: string, window: FramedWindow): void {
    const { components, scene } = this.options.board;
    const { title, close } = window;
    const frame = this.frameOf(id);
    this.unframe(id);
    const there = window.held.filter((held) => this.exists(held));
    const box = union(there.map((held) => scene.bounds(held) ?? null));
    if (!box) {
      return;
    }
    const pad = this.options.pad ?? 16;
    components.mount(
      windowFrame({
        id: frame,
        title,
        rect: {
          x: box.x - pad,
          y: box.y - pad,
          width: box.width + 2 * pad,
          height: box.height + 2 * pad,
        },
        onClose: () => {
          close();
          this.unframe(id);
          this.options.onClose?.(id);
        },
      }),
    );
    this.frames.set(frame, { title, held: there });
  }

  /** Takes a window's frame off; what it held stays. */
  unframe(id: string): void {
    const frame = this.frameOf(id);
    this.options.board.components.unmount(frame);
    this.frames.delete(frame);
  }

  /** The ids, with every window any of them belongs to: its frame and all it holds. */
  with(ids: readonly string[]): string[] {
    const windows = [...this.frames].filter(
      ([frame, { held }]) => ids.includes(frame) || held.some((each) => ids.includes(each)),
    );
    const out = new Set([...ids, ...windows.flatMap(([frame, { held }]) => [frame, ...held])]);
    return [...out].filter((x) => this.exists(x));
  }

  /** Moves a window by (dx, dy): its frame and all it holds. */
  moveBy(id: string, dx: number, dy: number): void {
    for (const x of this.with([id])) {
      this.options.board.components.move(x, { a: 1, b: 0, c: 0, d: 1, e: dx, f: dy });
      this.options.moved?.(x, dx, dy);
    }
  }

  /** The frames on the board now: each one's group, title, what it holds and its box. */
  list(): { id: string; title: string; held: readonly string[]; box: Rect }[] {
    const out: { id: string; title: string; held: readonly string[]; box: Rect }[] = [];
    for (const [frame, { title, held }] of this.frames) {
      const box = this.exists(frame) ? this.options.board.scene.bounds(frame, "geometry") : null;
      if (box) {
        out.push({ id: frame, title, held, box });
      }
    }
    return out;
  }
}
