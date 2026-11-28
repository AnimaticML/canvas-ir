// The board example, a toolkit Board with a document of its own: a picture from the image registry, drags the page
// commits, undo, tools from the toolbar card, arrows that hold on to shapes, Delete, and a pinch.
import type { Page } from "playwright-core";
import type { Check } from "./check-harness";
import { pinch, pixelOf } from "./check-harness";
import { nth } from "../src/nth";

interface BoardState {
  readonly changes: string[];
  readonly history: number;
  readonly groups: string[];
  readonly tool: string;
  readonly zoom: number;
}

const boardState = (page: Page): Promise<BoardState> =>
  page.evaluate(() => {
    const { boardExample } = window;
    const groups: string[] = [];
    for (const document of boardExample.doc) {
      groups.push(document.groups?.find((group) => group.parent === undefined)?.id ?? "");
    }
    return {
      changes: [...boardExample.changes],
      history: boardExample.history.length,
      groups,
      tool: boardExample.board.tools.current,
      zoom: boardExample.board.viewport.zoom,
    };
  });

interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

const boxOf = async (page: Page, id: string): Promise<Box> => {
  const found = await page.evaluate((key) => window.boardExample.board.scene.bounds(key), id);
  if (!found) {
    throw new Error(`nothing drawn for ${id}`);
  }
  return found;
};

/** A board point on the page: the view is (700, 20) at zoom 1, under a 40 px header. */
const onPage = (x: number, y: number) => ({ x: x + 700, y: y + 60 });

/** Drags on the board by `move`, holding Control (which turns snapping off) when asked. */
export const boardDrag = async (
  page: Page,
  from: { x: number; y: number },
  move: { x: number; y: number; ctrl?: boolean },
) => {
  if (move.ctrl) {
    await page.keyboard.down("Control");
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + move.x, from.y + move.y, { steps: 6 });
  await page.mouse.up();
  if (move.ctrl) {
    await page.keyboard.up("Control");
  }
  await page.waitForTimeout(50);
};

const picture = async (check: Check) => {
  // The picture is loaded by URL through the image registry, then drawn on the board by its key.
  const { page, expect } = check;
  await page
    .waitForFunction(() => !!window.boardExample.board.scene.getGroup("pin"), null, {
      timeout: 5000,
    })
    .catch(() => undefined);
  await page.waitForTimeout(100);
  const pin = await page.evaluate(() => {
    const { boardExample } = window;
    const scene = boardExample.board.scene;
    const op = scene.document.ops.find(
      (each) => each.kind === "image" && scene.groupChain(each.id).includes("pin"),
    );
    const image = op?.kind === "image" ? op.image : null;
    return {
      src: image?.src ?? null,
      outline: (image?.outline?.length ?? 0) > 0,
      committed: boardExample.changes.includes("drawn"),
    };
  });
  expect(
    pin.src === "pin" && pin.outline && pin.committed,
    `board: a picture loaded through the image registry is recorded by its key, with its outline, and committed (${String(pin.src)})`,
  );
  // A point on the pin's red head.
  const red = await pixelOf(page, { canvas: "#board", x: 700 + 152, y: 20 + 240 });
  expect(
    red.length > 0 && nth(red, 0) > 200 && nth(red, 1) < 80,
    `board: the renderer draws it from the registry (${red.join(",")})`,
  );
};

const same = (first: Box, second: Box): boolean =>
  Math.abs(first.x - second.x) < 0.01 && Math.abs(first.y - second.y) < 0.01;

const dragAndUndo = async (check: Check) => {
  const { page, expect } = check;
  const idea = await boxOf(page, "idea");
  const link = await boxOf(page, "idea-sketch");
  // Ctrl turns snapping off, so the shape moves by exactly the pointer.
  await boardDrag(page, onPage(150, 125), { x: 60, y: 120, ctrl: true });
  const moved = await boxOf(page, "idea");
  expect(
    same(moved, { ...idea, x: idea.x + 60, y: idea.y + 120 }) &&
      (await boardState(page)).changes.join() === "drawn,moved",
    "board: a drag moves a shape and the page commits it once",
  );
  expect(
    JSON.stringify(await boxOf(page, "idea-sketch")) !== JSON.stringify(link),
    "board: the arrows on it are drawn again",
  );
  await page.keyboard.press("Control+z");
  await page.waitForTimeout(50);
  expect(
    same(await boxOf(page, "idea"), idea) &&
      JSON.stringify(await boxOf(page, "idea-sketch")) === JSON.stringify(link),
    "board: undo loads the last document back, arrows and all",
  );
};

/** A tool from the card, then a rectangle on empty board; gives the rectangle's group. */
const drawRect = async (check: Check): Promise<string> => {
  const { page, expect } = check;
  const button = await page.evaluate(() =>
    window.boardExample.cards.scene.bounds("card-toolbar:tool-rect"),
  );
  if (button) {
    await page.mouse.click(button.x + 700 + button.width / 2, button.y + 60 + button.height / 2);
  }
  expect(
    (await boardState(page)).tool === "rect",
    "board: a button on the toolkit's toolbar picks a tool",
  );
  await boardDrag(page, onPage(150, 330), { x: 120, y: 70 });
  const after = await boardState(page);
  const rect = after.groups.find((group) => group.startsWith("drawn-rect")) ?? "";
  expect(
    !!rect && after.changes.at(-1) === "drawn",
    "board: the rectangle tool draws, and the page commits it",
  );
  await page.waitForTimeout(300);
  const inspected = await page.evaluate(
    () => document.querySelector('[aria-label="Selection"]')?.textContent ?? "",
  );
  expect(!!rect && inspected.includes(rect), "board: the inspector shows what was drawn, selected");
  return rect;
};

const drawArrow = async (check: Check, rect: string) => {
  // An arrow from the new rectangle to the round shape holds on to both.
  const { page, expect } = check;
  await page.keyboard.press("a");
  const box = await boxOf(page, rect);
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await boardDrag(page, onPage(middle.x, middle.y), {
    x: 360 + 70 - middle.x,
    y: 240 + 45 - middle.y,
  });
  const after = await boardState(page);
  const made = after.groups.find((group) => group.startsWith("drawn-arrow")) ?? "";
  expect(
    !!made && after.changes.at(-1) === "connected",
    "board: the arrow tool joins two shapes, and the page commits it",
  );
  await page.keyboard.press("v");
  const before = made ? await boxOf(page, made) : null;
  await boardDrag(page, onPage(360 + 70, 240 + 45), { x: 150, y: 60, ctrl: true });
  expect(
    !!made && JSON.stringify(await boxOf(page, made)) !== JSON.stringify(before),
    "board: the new arrow follows the shape it holds",
  );
};

const deleteAndUndo = async (check: Check) => {
  // Delete what is selected (the shape just dragged), and undo puts it back.
  const { page, expect } = check;
  await page.keyboard.press("Delete");
  const after = await boardState(page);
  expect(
    !after.groups.includes("shot") && after.changes.at(-1) === "removed",
    "board: Delete removes the selection, and the page commits it",
  );
  await page.keyboard.press("Control+z");
  expect((await boardState(page)).groups.includes("shot"), "board: undo brings it back");
};

const cleanArrow = async (check: Check) => {
  // The clean arrow: dashed, in right angles, labelled, and it follows the shape it holds too.
  const { page, expect } = check;
  const ops = await page.evaluate(() => {
    const scene = window.boardExample.board.scene;
    return scene.document.ops
      .filter((op) => scene.groupChain(op.id).includes("idea-shot"))
      .map((op) => ({
        kind: op.kind,
        dash: op.kind === "stroke" ? op.stroke.lineDash : null,
        text: op.kind === "text" ? op.text : null,
      }));
  });
  expect(
    ops.some((op) => op.kind === "stroke" && op.dash?.length === 2) &&
      ops.some((op) => op.text === "draft"),
    "board: a clean arrow is drawn dashed, with its label",
  );
  const before = await boxOf(page, "idea-shot");
  const shot = await boxOf(page, "shot");
  await boardDrag(page, onPage(shot.x + shot.width / 2, shot.y + shot.height / 2), { x: 0, y: 80 });
  expect(
    JSON.stringify(await boxOf(page, "idea-shot")) !== JSON.stringify(before),
    "board: the clean arrow follows the shape it holds",
  );
  await page.keyboard.press("Control+z");
};

export const checkBoard = async (check: Check): Promise<void> => {
  const { page } = check;
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.goto(`${check.origin}/board.html`);
  await page.waitForFunction(() => "boardExample" in window);
  await picture(check);
  await dragAndUndo(check);
  const rect = await drawRect(check);
  await drawArrow(check, rect);
  await deleteAndUndo(check);
  await cleanArrow(check);
  // Two fingers pinch the board.
  const zoom = (await boardState(page)).zoom;
  await pinch(page, 21, { x: 700, y: 500 });
  check.expect(
    Math.abs((await boardState(page)).zoom / zoom - 2) < 1e-6,
    "board: two fingers pinch it",
  );
};
