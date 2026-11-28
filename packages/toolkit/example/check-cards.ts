// The cards example, driven as a person would: drags a card, presses buttons with the pointer and with the keyboard
// on the accessibility mirror, pans, zooms with the wheel and with two fingers, lets a second finger cancel a drag, and
// undoes.
import type { Check } from "./check-harness";
import { mouseDrag, touch } from "./check-harness";

interface State {
  readonly cards: readonly { id: string; x: number; y: number; count: number }[];
  readonly history: number;
  readonly view: { zoom: number; x: number; y: number };
}

/** Reads the example's document, history and view, and turns its board points into screen points. */
export const cardsReader = (check: Check) => {
  const state = (): Promise<State> =>
    check.page.evaluate(() => {
      const { example } = window;
      return {
        cards: example.doc.cards,
        history: example.history.length,
        view: example.viewport.view,
      };
    });
  const card = async (id: string) => {
    const found = (await state()).cards.find((each) => each.id === id);
    if (!found) {
      throw new Error(`no card ${id}`);
    }
    return found;
  };
  // The board's canvas starts 40px down.
  const screen = async (x: number, y: number) => {
    const { view } = await state();
    return { x: x * view.zoom + view.x, y: y * view.zoom + view.y + 40 };
  };
  return { state, card, screen };
};

type Reader = ReturnType<typeof cardsReader>;

const dragAndTap = async (check: Check, read: Reader) => {
  const { page, expect } = check;
  // A title bar dragged by (100, 50) moves its card by that, committed once.
  const bar = await read.screen(300 + 60, 30 + 14);
  await page.mouse.move(bar.x, bar.y);
  await page.mouse.down();
  for (let i = 1; i <= 5; i++) {
    await page.mouse.move(bar.x + 20 * i, bar.y + 10 * i);
  }
  await page.mouse.up();
  const sketch = await read.card("sketch");
  expect(
    sketch.x === 400 && sketch.y === 80 && (await read.state()).history === 1,
    "dragging a title bar moves the card and commits once",
  );
  // A press on a button runs its action; a tiny wobble is still a tap.
  const button = await read.screen(40 + 40, 60 + 110 - 22);
  await mouseDrag(page, button, { x: 3, y: 2, steps: 1 });
  expect((await read.card("idea")).count === 1, "a tap on a button runs its action");
  // The accessibility mirror's button runs the same action from the keyboard.
  await page.waitForSelector('[aria-label="Press Shot"]');
  await page.focus('[aria-label="Press Shot"]');
  await page.keyboard.press("Enter");
  expect(
    (await read.card("shot")).count === 1,
    "Enter on the mirrored button runs the same action",
  );
};

const pan = async (check: Check, read: Reader) => {
  // Dragging empty board pans without touching the document.
  const before = await read.state();
  await mouseDrag(check.page, { x: 700, y: 500 }, { x: -50, y: -30, steps: 4 });
  const after = await read.state();
  check.expect(
    after.view.x === before.view.x - 50 &&
      after.view.y === before.view.y - 30 &&
      after.history === before.history,
    "dragging empty board pans and changes nothing else",
  );
};

const ANCHOR = { x: 450, y: 300 };

/** Where the anchor is on the board, in board units. */
const worldAt = (view: State["view"]) => ({
  x: (ANCHOR.x - view.x) / view.zoom,
  y: (ANCHOR.y - 40 - view.y) / view.zoom,
});

const wheel = async (check: Check, read: Reader) => {
  const { page, expect } = check;
  // The first ambiguous burst pans immediately, then the learned wheel zooms around the pointer.
  const before = (await read.state()).view;
  await page.evaluate(({ x, y }) => {
    const board = document.getElementById("board");
    for (let i = 0; i < 3; i++) {
      board?.dispatchEvent(new WheelEvent("wheel", { clientX: x, clientY: y, deltaY: -100 }));
    }
  }, ANCHOR);
  const panned = (await read.state()).view;
  expect(
    panned.zoom === before.zoom && panned.y === before.y + 300,
    "the ambiguous wheel burst pans immediately",
  );
  await page.waitForTimeout(120);
  const worldBefore = worldAt(panned);
  await page.mouse.move(ANCHOR.x, ANCHOR.y);
  await page.mouse.wheel(0, -300);
  await page.waitForTimeout(50);
  const zoomed = (await read.state()).view;
  const worldAfter = worldAt(zoomed);
  expect(
    zoomed.zoom > 1.2 &&
      Math.abs(worldAfter.x - worldBefore.x) < 1e-6 &&
      Math.abs(worldAfter.y - worldBefore.y) < 1e-6,
    "the wheel zooms around the pointer",
  );
};

const pinchZoom = async (check: Check, read: Reader) => {
  // Two fingers spreading zoom in; the finger left after them neither taps nor drags.
  const { page } = check;
  const zoom = (await read.state()).view.zoom;
  await touch(page, { type: "pointerdown", id: 1, x: 300, y: 300 });
  await touch(page, { type: "pointerdown", id: 2, x: 400, y: 300 });
  await touch(page, { type: "pointermove", id: 2, x: 450, y: 300 });
  await touch(page, { type: "pointerup", id: 2, x: 450, y: 300 });
  await touch(page, { type: "pointermove", id: 1, x: 200, y: 300 });
  await touch(page, { type: "pointerup", id: 1, x: 200, y: 300 });
  const after = await read.state();
  check.expect(
    Math.abs(after.view.zoom / zoom - 1.5) < 1e-6,
    "two fingers spreading by half again zoom by half again",
  );
  check.expect(
    after.cards.find((card) => card.id === "idea")?.count === 1,
    "the finger left after a pinch neither taps nor drags",
  );
};

const secondFinger = async (check: Check, read: Reader) => {
  // A second finger during a card drag puts the card back uncommitted.
  const { page } = check;
  const history = (await read.state()).history;
  const sketch = await read.card("sketch");
  const { x, y } = await read.screen(sketch.x + 60, sketch.y + 14);
  await touch(page, { type: "pointerdown", id: 1, x, y });
  await touch(page, { type: "pointermove", id: 1, x: x + 40, y });
  await touch(page, { type: "pointermove", id: 1, x: x + 80, y });
  await touch(page, { type: "pointerdown", id: 2, x: x + 200, y: y + 100 });
  await touch(page, { type: "pointerup", id: 2, x: x + 200, y: y + 100 });
  await touch(page, { type: "pointerup", id: 1, x: x + 80, y });
  const after = await read.card("sketch");
  check.expect(
    after.x === sketch.x && after.y === sketch.y && (await read.state()).history === history,
    "a second finger cancels a card drag: it goes back and nothing is committed",
  );
};

const undo = async (check: Check, read: Reader) => {
  // Undo is the application's: it steps back through what was committed.
  for (let i = 0; i < 3; i++) {
    await check.page.keyboard.press("Control+z");
  }
  const sketch = await read.card("sketch");
  check.expect(
    sketch.x === 300 && sketch.y === 30 && (await read.state()).history === 0,
    "undo steps back through the application's own history",
  );
};

export const checkCards = async (check: Check): Promise<void> => {
  await check.page.goto(`${check.origin}/`);
  await check.page.waitForFunction(() => "example" in window);
  const read = cardsReader(check);
  await dragAndTap(check, read);
  await pan(check, read);
  await wheel(check, read);
  await pinchZoom(check, read);
  await secondFinger(check, read);
  await undo(check, read);
};
