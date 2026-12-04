import assert from "node:assert/strict";
import { Scene } from "canvas-ir";
import type { Page } from "playwright-core";
import { addBoardSample, openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { exportBoard, exportDrawing, reopenBoard } from "./check-playground-files";
import { chooseSample } from "./check-sample-chooser";

export async function checkDrawnSamples(page: Page): Promise<void> {
  const before = await page.evaluate(() => window.playgroundWorld?.listSamples().length ?? 0);
  await chooseSample(page, "Text in a circle");
  await page.waitForFunction(
    (count) => window.playgroundWorld?.listSamples().length === count,
    before + 1,
  );
  const layout = openBoardLayout(await exportBoard(page));
  const circle = Object.values(layout.samples).find(
    ({ component }) => component === "Text in a circle",
  );
  assert(circle);
  const shapes = addBoardSample(layout, {
    id: "sample:shapes",
    component: "Canvas shapes",
    position: { x: 1000, y: 600 },
  });
  await reopenBoard(page, saveBoardLayout(layout));
  await verifyDrawing(page, { circle: circle.id, shapes });
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), circle.id));
  const reopened = openBoardLayout(await exportBoard(page));
  assert.equal(reopened.samples[circle.id], undefined);
  assert.equal(reopened.samples[shapes]?.component, "Canvas shapes");
}

async function verifyDrawing(page: Page, ids: { circle: string; shapes: string }): Promise<void> {
  const scene = new Scene(await exportDrawing(page));
  const text = scene.groupOps(ids.circle).map((id) => scene.get(id));
  const shapes = scene.groupOps(ids.shapes).map((id) => scene.get(id));
  assert(text.some((op) => op?.kind === "text" && op.text.includes("container")));
  assert(shapes.some((op) => op?.kind === "stroke"));
  assert(shapes.some((op) => op?.kind === "fill"));
}
