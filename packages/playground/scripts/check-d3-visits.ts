import assert from "node:assert/strict";
import { Scene } from "canvas-ir";
import type { Page } from "playwright-core";
import { DEFAULT_VISITS } from "../src/chart-data";
import { openBoardLayout } from "../src/world/board-layout";
import { exportBoard, exportDrawing, reopenBoard } from "./check-playground-files";
import type { SampleInstance } from "../src/world/sample-instance";

function chartPoint(page: Page, id: string, visits: number) {
  return page.locator(`[data-node^="${id}/"][aria-label="Jan: ${String(visits)} visits"]`);
}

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
  const point = chartPoint(page, id, visits);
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

async function openVisitsDialog(page: Page, id: string) {
  await page.getByRole("button", { name: "Edit chart visits", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit chart visits" });
  await dialog.getByRole("combobox", { name: "Chart", exact: true }).selectOption(id);
  return dialog;
}

async function changeJanuary(page: Page, id: string): Promise<void> {
  const box = await chartPoint(page, id, 54).boundingBox();
  assert(box);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.getByRole("button", { name: "Edit chart visits", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit chart visits" });
  assert.equal(await dialog.getByRole("combobox", { name: "Chart", exact: true }).inputValue(), id);
  const input = dialog.getByRole("spinbutton", { name: "Visits" });
  assert.equal(await input.inputValue(), "54");
  await page.evaluate(({ id, series }) => window.playgroundWorld?.setChartVisits(id, series), {
    id,
    series: [54, 70, ...DEFAULT_VISITS.slice(2)],
  });
  await input.fill("80");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForFunction(
    (id) => window.playgroundWorld?.readComponent(id)?.visits?.[0] === 80,
    id,
  );
}

async function verifyStaleJanuary(page: Page, id: string): Promise<void> {
  const dialog = await openVisitsDialog(page, id);
  const input = dialog.getByRole("spinbutton", { name: "Visits" });
  assert.equal(await input.inputValue(), "80");
  await page.evaluate(
    (id) => window.playgroundWorld?.setChartVisit(id, { month: 0, expected: 80, visits: 85 }),
    id,
  );
  await input.fill("90");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await dialog.getByRole("alert").filter({ hasText: "Visits for Jan changed" }).waitFor();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  assert.equal(openBoardLayout(await exportBoard(page)).samples[id]?.visits?.[0], 85);
}

async function verifyEditedSeries(page: Page, id: string, other: string): Promise<void> {
  const before = new Scene(await exportDrawing(page));
  await changeJanuary(page, id);
  const source = await exportBoard(page);
  assert.deepEqual(openBoardLayout(source).samples[id]?.visits, [
    80,
    70,
    ...DEFAULT_VISITS.slice(2),
  ]);
  await reopenBoard(page, source);
  assert.deepEqual(
    openBoardLayout(await exportBoard(page)).samples[id]?.visits?.slice(0, 2),
    [80, 70],
  );
  const after = new Scene(await exportDrawing(page));
  assert(januaryY(after, id, 80) < januaryY(before, id, 54));
  assert.equal(januaryY(after, other, 42), januaryY(before, other, 42));
  await verifyChartTooltip(page, id, 80);
  await verifyStaleJanuary(page, id);
}

async function addCharts(page: Page, charts: SampleInstance[]): Promise<void> {
  await page.evaluate(async (charts) => {
    for (const chart of charts) {
      await window.playgroundWorld?.addSample(chart);
    }
  }, charts);
}

export async function verifyCharts(page: Page): Promise<void> {
  const id = "sample:visits-east";
  const position = { x: 900, y: 1040 };
  const visits = [54, ...DEFAULT_VISITS.slice(1)];
  await addCharts(page, [
    { id: "sample:visits-west", component: "D3 chart", position: { x: 1700, y: 1040 } },
    { id, component: "D3 chart", position, visits },
  ]);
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
