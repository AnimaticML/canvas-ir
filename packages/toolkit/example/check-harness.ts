// What every part of the browser check shares: the page, the expectation that records a pass or a failure, and the
// pointer moves a person makes.
import type { Page } from "playwright-core";

export interface Check {
  readonly page: Page;
  /** Where the built examples are served. */
  readonly origin: string;
  readonly expect: (ok: boolean, what: string) => void;
}

/** Records each expectation, printing it as it goes, and keeps the ones that failed. */
export const expectations = (): {
  readonly expect: Check["expect"];
  readonly failures: readonly string[];
} => {
  const failures: string[] = [];
  const expect = (ok: boolean, what: string): void => {
    console.log(`${ok ? "✓" : "✗"} ${what}`);
    if (!ok) {
      failures.push(what);
    }
  };
  return { expect, failures };
};

export interface Touch {
  readonly type: string;
  readonly id: number;
  readonly x: number;
  readonly y: number;
}

/** Dispatches a touch pointer event on the board's canvas, as a finger would. */
export const touch = (page: Page, finger: Touch): Promise<void> =>
  page.evaluate(({ type, id, x, y }) => {
    document.getElementById("board")?.dispatchEvent(
      new PointerEvent(type, {
        pointerId: id,
        pointerType: "touch",
        clientX: x,
        clientY: y,
        bubbles: true,
        isPrimary: id === 1,
      }),
    );
  }, finger);

/** Two fingers, `first` and `first + 1`, land 100 px apart at `from` and spread to 200 px, then lift. */
export const pinch = async (page: Page, first: number, from: { x: number; y: number }) => {
  const { x, y } = from;
  await touch(page, { type: "pointerdown", id: first, x, y });
  await touch(page, { type: "pointerdown", id: first + 1, x: x + 100, y });
  await touch(page, { type: "pointermove", id: first + 1, x: x + 200, y });
  await touch(page, { type: "pointerup", id: first + 1, x: x + 200, y });
  await touch(page, { type: "pointerup", id: first, x, y });
};

/** Presses the mouse at `from`, moves it by `move` in a few steps, and lets go. */
export const mouseDrag = async (
  page: Page,
  from: { x: number; y: number },
  move: { x: number; y: number; steps?: number },
) => {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + move.x, from.y + move.y, { steps: move.steps ?? 5 });
  await page.mouse.up();
};

/** The red, green, blue and alpha of one CSS pixel of a canvas. */
export const pixelOf = (page: Page, at: { canvas: string; x: number; y: number }) =>
  page.evaluate(({ canvas: selector, x, y }) => {
    const canvas = document.querySelector(selector);
    if (!(canvas instanceof HTMLCanvasElement)) {
      return [];
    }
    const dpr = canvas.width / canvas.getBoundingClientRect().width;
    const data = canvas
      .getContext("2d")
      ?.getImageData(Math.round(x * dpr), Math.round(y * dpr), 1, 1);
    return data ? [...data.data] : [];
  }, at);
