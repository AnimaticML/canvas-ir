// The board in React: made when its stage mounts, with what the app's setup drew; gone when it unmounts, and made
// again on a remount.
import type { Page } from "playwright-core";
import type { Check } from "./check-harness";
import { pixelOf } from "./check-harness";
import { nth } from "../src/nth";

const reactState = (page: Page) =>
  page.evaluate(() => {
    const { reactExample } = window;
    return {
      log: reactExample.log.join(),
      made: !!reactExample.board,
      hello: !!reactExample.board?.scene.getGroup("hello"),
      mirrors: document.querySelectorAll(".canvas-ir-a11y").length,
      sinks: document.querySelectorAll("textarea").length,
      canvases: document.querySelectorAll("canvas").length,
    };
  });

const mounted = async (check: Check) => {
  const { page, expect } = check;
  const state = await reactState(page);
  const blue = await pixelOf(page, { canvas: "canvas", x: 160, y: 130 });
  expect(
    state.made && state.hello && state.log === "setup" && state.canvases === 3,
    `react: useBoard makes the board when its stage mounts and runs the setup once (${state.log})`,
  );
  expect(
    blue.length > 0 && nth(blue, 2) > 200 && nth(blue, 0) < 80,
    `react: the board draws what the setup put on it (${blue.join(",")})`,
  );
};

const toggle = async (page: Page) => {
  await page.click("#toggle");
  await page.waitForTimeout(50);
  return reactState(page);
};

export const checkReact = async (check: Check): Promise<void> => {
  const { page, expect } = check;
  await page.setViewportSize({ width: 900, height: 600 });
  await page.goto(`${check.origin}/react.html`);
  await page
    .waitForFunction(() => !!window.reactExample.board, null, { timeout: 5000 })
    .catch(() => undefined);
  await page.waitForTimeout(100);
  await mounted(check);
  const closed = await toggle(page);
  expect(
    !closed.made &&
      closed.log === "setup,cleanup" &&
      closed.canvases === 0 &&
      closed.mirrors === 0 &&
      closed.sinks === 0,
    `react: unmounting runs the cleanup and disposes the board (${String(closed.mirrors)} mirrors, ${String(closed.sinks)} textareas)`,
  );
  const opened = await toggle(page);
  expect(
    opened.made && opened.hello && opened.log === "setup,cleanup,setup",
    "react: mounting again makes a new board",
  );
};
