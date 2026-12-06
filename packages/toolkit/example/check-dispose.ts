// The board example taken off the page: what the page passed in is what the board and the cards use, a disposed panel
// leaves the board, and once the board is disposed nothing a person does changes it.
import type { Page } from "playwright-core";
import type { Check } from "./check-harness";
import { pinch } from "./check-harness";
import { boardDrag } from "./check-board";

const passedIn = async (check: Check) => {
  const { page, expect } = check;
  await page.goto(`${check.origin}/board.html?fixed-theme`);
  const passed = await page.evaluate(() => {
    const { boardExample } = window;
    return {
      same:
        boardExample.board.text === boardExample.text &&
        boardExample.cards.text === boardExample.text,
      inStage: boardExample.text.element.parentElement?.id,
      accent: boardExample.cards.colors.accent,
    };
  });
  expect(
    passed.same && passed.inStage === "stage" && passed.accent === "#0d9488",
    "board: the text input and theme the page passes in are the ones used",
  );
  await page.evaluate(() => {
    window.boardExample.panels.toolbar.dispose();
  });
  const toolbarGone = await page.evaluate(
    () =>
      window.boardExample.cards.scene.getGroup("card-toolbar") === undefined &&
      !window.boardExample.cards.scene.bounds("card-toolbar:tool-rect"),
  );
  expect(toolbarGone, "board: a disposed panel leaves the board");
};

const boardNow = (page: Page) =>
  page.evaluate(() => {
    const { board } = window.boardExample;
    return {
      zoom: board.viewport.zoom,
      view: JSON.stringify(board.viewport.view),
      tool: board.tools.current,
      selected: board.selected.length,
    };
  });

const onPage = (page: Page) =>
  page.evaluate(() => ({
    mirrors: document.querySelectorAll(".canvas-ir-a11y").length,
    sinks: document.querySelectorAll("textarea").length,
  }));

export const checkDispose = async (check: Check): Promise<void> => {
  const { page, expect } = check;
  await passedIn(check);
  await page.evaluate(() => {
    window.boardExample.dispose();
  });
  const before = await boardNow(page);
  const left = await onPage(page);
  await page.mouse.move(900, 400);
  await page.mouse.wheel(0, 300);
  await boardDrag(page, { x: 1000, y: 500 }, { x: 80, y: 40 });
  await page.keyboard.press("r");
  await pinch(page, 31, { x: 700, y: 500 });
  await page.waitForTimeout(100);
  const after = await boardNow(page);
  expect(
    JSON.stringify(after) === JSON.stringify(before),
    "board: once disposed, the wheel, pointer, pinch and keys change nothing",
  );
  expect(
    left.mirrors === 0 && left.sinks === 0,
    `board: disposing takes the mirrors and the text input off the page (${String(left.mirrors)} mirrors, ${String(left.sinks)} textareas)`,
  );
};
