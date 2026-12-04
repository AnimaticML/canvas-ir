import assert from "node:assert/strict";
import { Scene } from "canvas-ir";
import type { Page } from "playwright-core";
import { DEFAULT_VISITS } from "../src/chart-data";
import { openBoardLayout } from "../src/world/board-layout";
import { exportBoard, exportDrawing, reopenBoard } from "./check-playground-files";
import { chooseSample } from "./check-sample-chooser";

async function verifyChartTooltip(page: Page, id: string, visits: number): Promise<void> {
  await page.evaluate(() => {
    const overlay = document.querySelector<HTMLCanvasElement>("#overlay");
    const context = overlay?.getContext("2d");
    if (!overlay || !context) {
      throw new Error("The Playground overlay is unavailable");
    }
    const fillText = context.fillText.bind(context);
    context.fillText = (...args) => {
      overlay.dataset.lastText = args[0];
      fillText(...args);
    };
  });
  const point = page.locator(`[data-node^="${id}/"][aria-label="Jan: ${String(visits)} visits"]`);
  const box = await point.boundingBox();
  assert(box, `The reopened chart ${id} exposes the January point`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(
    (label) => document.querySelector<HTMLCanvasElement>("#overlay")?.dataset.lastText === label,
    `visits: ${String(visits)}`,
  );
}

function januaryY(scene: Scene, id: string, visits: number): number {
  const point = scene.document.groups?.find(
    (group) =>
      group.id.startsWith(`${id}/`) && group.meta?.label === `Jan: ${String(visits)} visits`,
  );
  assert(point);
  const bounds = scene.bounds(point.id);
  assert(bounds);
  return bounds.y;
}

async function changeJanuary(page: Page, id: string): Promise<void> {
  await page.getByRole("button", { name: "Edit chart visits", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit chart visits" });
  await dialog.getByRole("combobox", { name: "Chart", exact: true }).selectOption(id);
  const input = dialog.getByRole("spinbutton", { name: "Visits" });
  assert.equal(await input.inputValue(), "54");
  await input.fill("80");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForFunction(
    (id) => window.playgroundWorld?.readComponent(id)?.visits?.[0] === 80,
    id,
  );
}

async function verifyEditedSeries(page: Page, id: string, other: string): Promise<void> {
  const before = new Scene(await exportDrawing(page));
  await changeJanuary(page, id);
  const source = await exportBoard(page);
  assert.deepEqual(openBoardLayout(source).samples[id]?.visits, [80, ...DEFAULT_VISITS.slice(1)]);
  await reopenBoard(page, source);
  const after = new Scene(await exportDrawing(page));
  assert(januaryY(after, id, 80) < januaryY(before, id, 54));
  assert.equal(januaryY(after, other, 42), januaryY(before, other, 42));
  await verifyChartTooltip(page, id, 80);
}

export async function verifyCharts(page: Page): Promise<void> {
  await chooseSample(page, "D3 chart");
  await page.waitForFunction(() => window.playgroundWorld?.listSamples().length === 2);
  const id = "sample:visits-east";
  const position = { x: 900, y: 1040 };
  const visits = [54, ...DEFAULT_VISITS.slice(1)];
  assert.equal(
    await page.evaluate((sample) => window.playgroundWorld?.addSample(sample), {
      id,
      component: "D3 chart",
      position,
      visits,
    }),
    id,
  );
  const source = await exportBoard(page);
  const charts = Object.values(openBoardLayout(source).samples).filter(
    ({ component }) => component === "D3 chart",
  );
  assert.equal(charts.length, 2);
  await reopenBoard(page, source);
  assert.deepEqual(await page.evaluate((id) => window.playgroundWorld?.readComponent(id), id), {
    id,
    kind: "sample",
    component: "D3 chart",
    position,
    visits,
  });
  const other = charts.find((chart) => chart.id !== id);
  assert(other);
  await verifyEditedSeries(page, id, other.id);
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), id));
  await reopenBoard(page, await exportBoard(page));
  const surviving = openBoardLayout(await exportBoard(page)).samples;
  assert.equal(surviving[id], undefined);
  assert.deepEqual(surviving[other.id], other);
  await verifyChartTooltip(page, other.id, 42);
}
