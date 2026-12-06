import { colorPairs } from "@canvas-ir/toolkit/theme";
import type { Page } from "playwright-core";
import type { Check } from "./check-harness";
import { pixelOf } from "./check-harness";

async function afterPaint(page: Page): Promise<void> {
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.evaluate(() => new Promise(requestAnimationFrame));
}

async function cardsState(page: Page) {
  return page.evaluate(() => {
    const { controls, doc, layer, scene, viewport } = window.example;
    return {
      state: {
        doc: JSON.stringify(scene.document),
        bend: controls.get<{ value: number }>("bend")?.state.value,
        view: viewport.matrix,
        position: doc.controls,
      },
      colors: layer.colors,
    };
  });
}

async function checkCardsTheme({ page, origin, expect }: Check): Promise<void> {
  await page.goto(`${origin}/index.html`);
  const initial = await cardsState(page);
  const point = {
    canvas: "#cards",
    x: initial.state.position.x + 55,
    y: initial.state.position.y + 88,
  };
  await afterPaint(page);
  const light = await pixelOf(page, point);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => window.example.layer.colors.panel === "#20201f");
  await afterPaint(page);
  const { colors, state: dark } = await cardsState(page);
  const darkPixel = await pixelOf(page, point);
  expect(
    light.join() !== darkPixel.join() && colors.accent === colorPairs.dark.blue.fg,
    "cards: the canvas and its resolved palette change in dark mode",
  );
  expect(
    JSON.stringify(dark) === JSON.stringify(initial.state),
    "cards: authored IR, controls and view survive the change",
  );
}

async function boardState(page: Page) {
  return page.evaluate(() => {
    const { board } = window.boardExample;
    return {
      selection: board.selected,
      view: board.view,
      drawings: JSON.stringify(board.documents()),
    };
  });
}

async function checkBoardTheme({ page, origin, expect }: Check): Promise<void> {
  await page.goto(`${origin}/board.html`);
  await page.waitForFunction(() => !!window.boardExample.board.scene.getGroup("pin"));
  await page.evaluate(() => {
    window.boardExample.board.select(["idea"]);
  });
  const initial = await boardState(page);
  const point = { canvas: "#overlay", x: 840, y: 99 };
  await afterPaint(page);
  const start = await pixelOf(page, point);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(() => window.boardExample.cards.colors.accent === "#9CC4FF");
  await afterPaint(page);
  const dark = await pixelOf(page, point);
  expect(
    start[3] === 255 && dark[3] === 255 && start.join() !== dark.join(),
    "board: the selected outline redraws when the scheme changes",
  );
  expect(
    JSON.stringify(await boardState(page)) === JSON.stringify(initial),
    "board: selection, viewport and authored drawings survive the change",
  );
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => window.boardExample.cards.colors.accent === "#2867A5");
  await afterPaint(page);
  expect((await pixelOf(page, point)).join() === start.join(), "board: the light outline returns");
}

async function checkFixedTheme({ page, expect }: Check): Promise<void> {
  await page.emulateMedia({ colorScheme: "dark" });
  const fixed = await page.evaluate(() => window.boardExample.cards.colors);
  expect(
    fixed.accent === "#0d9488" && fixed.hover === "#764500",
    "board: the injected fixed palette survives a system switch",
  );
}

async function checkReactTheme({ page, origin, expect }: Check): Promise<void> {
  await page.goto(`${origin}/react.html`);
  await page.waitForFunction(() => window.reactExample.board !== null);
  await page.evaluate(() => {
    window.reactExample.board?.select(["hello"]);
  });
  await afterPaint(page);
  const point = { canvas: "#root canvas:nth-of-type(3)", x: 160, y: 80 };
  const light = await pixelOf(page, point);
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(
    () => document.documentElement.style.getPropertyValue("--toolkit-accent") === "#9CC4FF",
  );
  await afterPaint(page);
  const dark = await pixelOf(page, point);
  const shape = await pixelOf(page, { canvas: "#root canvas:first-of-type", x: 160, y: 120 });
  expect(
    light[3] === 255 &&
      dark[3] === 255 &&
      light.join() !== dark.join() &&
      shape.join() === "37,99,235,255",
    `react: switching the scheme repaints the outline and keeps the drawing (${light.join(",")} → ${dark.join(",")}; drawing ${shape.join(",")})`,
  );
}

export const checkTheme = async (check: Check): Promise<void> => {
  const { page, origin } = check;
  await page.emulateMedia({ colorScheme: "light" });
  await checkCardsTheme(check);
  await page.emulateMedia({ colorScheme: "light" });
  await checkBoardTheme(check);
  await page.goto(`${origin}/board.html?fixed-theme`);
  await checkFixedTheme(check);
  await page.emulateMedia({ colorScheme: "light" });
  await checkReactTheme(check);
  await page.emulateMedia({ colorScheme: "light" });
};
