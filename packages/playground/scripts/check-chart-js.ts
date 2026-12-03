import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { exportBoard, reopenBoard } from "./check-playground-files";
import { chooseSample } from "./check-sample-chooser";

async function hoverBar(page: Page, id: string): Promise<void> {
  await page.evaluate(() => {
    const overlay = document.querySelector<HTMLCanvasElement>("#overlay");
    const context = overlay?.getContext("2d");
    if (!overlay || !context) {
      throw new Error("The Playground overlay is unavailable");
    }
    const fillText = context.fillText.bind(context);
    context.fillText = (...args) => {
      overlay.dataset.chartTooltip = args[0];
      fillText(...args);
    };
  });
  const chart = page.locator(`[data-node^="${id}/"][aria-label^="Bar chart of visits"]`);
  const box = await chart.boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width * 0.115, box.y + box.height * 0.72);
  await page.waitForFunction(
    () =>
      document.querySelector<HTMLCanvasElement>("#overlay")?.dataset.chartTooltip === "Visits: 42",
  );
}

export async function checkChartJs(page: Page): Promise<void> {
  await chooseSample(page, "Chart.js chart");
  await page.locator('[data-node^="sample:"][aria-label^="Bar chart of visits"]').waitFor();
  const source = await exportBoard(page);
  const sample = Object.values(openBoardLayout(source).samples).find(
    ({ component }) => component === "Chart.js chart",
  );
  assert(sample);
  await reopenBoard(page, source);
  await hoverBar(page, sample.id);
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), sample.id));
  await page.locator(`[data-node^="${sample.id}/"]`).first().waitFor({ state: "detached" });
  const remaining = await exportBoard(page);
  assert.equal(openBoardLayout(remaining).samples[sample.id], undefined);
  assert.equal(await page.getByRole("img", { name: /^Bar chart of visits/ }).count(), 1);
}
