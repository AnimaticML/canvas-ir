import assert from "node:assert/strict";
import { accessibilityTree, Scene } from "canvas-ir";
import type { Page } from "playwright-core";
import { addBoardSample, openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { exportBoard, exportDrawing, reopenBoard } from "./check-playground-files";
import { chooseSample } from "./check-sample-chooser";

export async function checkDrawnSamples(page: Page): Promise<void> {
  const before = await page.evaluate(() => window.playgroundWorld?.listSamples().length ?? 0);
  await chooseSample(page, "Text in a circle", "North");
  await page.waitForFunction(
    (count) => window.playgroundWorld?.listSamples().length === count,
    before + 1,
  );
  const layout = openBoardLayout(await exportBoard(page));
  const circle = Object.values(layout.samples).find(
    ({ component }) => component === "Text in a circle",
  );
  assert(circle);
  const second = addBoardSample(layout, {
    id: "sample:south",
    component: "Text in a circle",
    position: { x: 800, y: 600 },
    text: "South",
  });
  const shapes = addBoardSample(layout, {
    id: "sample:shapes",
    component: "Canvas shapes",
    position: { x: 1000, y: 600 },
  });
  await reopenBoard(page, saveBoardLayout(layout));
  const scene = new Scene(await exportDrawing(page));
  verifyCircle(scene, circle.id, "North");
  verifyCircle(scene, second, "South");
  verifyShapes(scene, shapes);
  const saved = openBoardLayout(await exportBoard(page));
  assert.equal(saved.samples[circle.id]?.text, "North");
  assert.equal(saved.samples[second]?.text, "South");
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), circle.id));
  const reopened = openBoardLayout(await exportBoard(page));
  assert.equal(reopened.samples[circle.id], undefined);
  assert.equal(reopened.samples[shapes]?.component, "Canvas shapes");
  await verifyTextBlock(page);
}

function verifyCircle(scene: Scene, id: string, label: string): void {
  const ops = scene.groupOps(id).map((id) => scene.get(id));
  assert(ops.some((op) => op?.kind === "text" && op.text === label));
  assert(ops.some((op) => op?.kind === "fill"));
}

function verifyShapes(scene: Scene, id: string): void {
  const shapes = scene.groupOps(id).map((id) => scene.get(id));
  assert(shapes.some((op) => op?.kind === "stroke"));
  assert(shapes.some((op) => op?.kind === "fill"));
}

async function verifyTextBlock(page: Page): Promise<void> {
  const layout = openBoardLayout(await exportBoard(page));
  const id = addBoardSample(layout, {
    id: "sample:linked-note",
    component: "Text block",
    position: { x: 1350, y: 740 },
  });
  await reopenBoard(page, saveBoardLayout(layout));
  const scene = new Scene(await exportDrawing(page));
  const link = scene.document.groups?.find(
    ({ id: group, meta }) => group.startsWith(`${id}/`) && meta?.href,
  );
  assert(link);
  const word = scene.groupOps(link.id)[0];
  const target = scene.bounds(word ?? link.id, "index");
  const node = accessibilityTree(scene).find(
    ({ id: nodeId, bounds }) => nodeId.startsWith(`${id}/`) && bounds && bounds.width > 0,
  );
  assert(target && node?.bounds && node.bounds.width > 0);
  const box = await page.locator(`[data-node="${node.id}"]`).boundingBox();
  assert(box);
  const scale = box.width / node.bounds.width;
  await page.evaluate(() => {
    window.open = (url) => {
      document.body.dataset.openedLink = String(url);
      return null;
    };
  });
  await page.mouse.click(
    box.x + (target.x + target.width / 2 - node.bounds.x) * scale,
    box.y + (target.y + target.height / 2 - node.bounds.y) * scale,
  );
  assert.equal(await page.locator("body").getAttribute("data-opened-link"), link.meta?.href);
}
