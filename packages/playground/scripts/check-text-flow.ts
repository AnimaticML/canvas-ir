import assert from "node:assert/strict";
import { Scene } from "canvas-ir";
import type { Locator, Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { exportBoard, exportDrawing, reopenBoard } from "./check-playground-files";

async function countBoardWrites(page: Page): Promise<void> {
  await page.evaluate(() => {
    const proto = Storage.prototype;
    const setItem = Object.getOwnPropertyDescriptor(proto, "setItem")
      ?.value as typeof proto.setItem;
    document.body.dataset.worldWrites = "0";
    proto.setItem = function (key, value) {
      if (key === "canvasIrPlaygroundWorld") {
        document.body.dataset.worldWrites = String(Number(document.body.dataset.worldWrites) + 1);
      }
      setItem.call(this, key, value);
    };
  });
}

async function zoomControl(page: Page, slider: Locator) {
  const initial = await slider.boundingBox();
  assert(initial);
  await page.locator("#board").dispatchEvent("wheel", {
    ctrlKey: true,
    deltaY: -850,
    clientX: initial.x + initial.width / 2,
    clientY: initial.y + initial.height / 2,
  });
  const box = await slider.boundingBox();
  assert(box);
  return box;
}

async function dragPreview(page: Page, slider: Locator, heightRatio: number): Promise<void> {
  const value = await slider.getAttribute("aria-valuenow");
  assert(value);
  const box = await zoomControl(page, slider);
  await countBoardWrites(page);
  const x = box.x + box.width / 2;
  const y = box.y + box.height * heightRatio;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + box.width * 0.35, y, { steps: 9 });
  await slider.and(page.locator(`[aria-valuenow]:not([aria-valuenow="${value}"])`)).waitFor();
}

async function verifyDragCommit(
  page: Page,
  name: string,
  field: "margin" | "fontSize",
): Promise<void> {
  const before = openBoardLayout(await exportBoard(page));
  assert(before.drawings && before.drawings.length >= 2);
  assert(before.textFlow);
  const slider = page.getByRole("slider", { name, exact: true });
  await dragPreview(page, slider, field === "margin" ? 0.5 : 0.36);
  assert.equal(await page.locator("body").getAttribute("data-world-writes"), "0");
  assert.equal(
    await page.evaluate(
      (key) => window.playgroundWorld?.readComponent("content:Text%20around%20shapes")?.[key],
      field,
    ),
    before.textFlow[field],
  );
  await page.mouse.up();
  assert.equal(await page.locator("body").getAttribute("data-world-writes"), "1");
  const source = await exportBoard(page);
  const saved = openBoardLayout(source);
  const unchanged = field === "margin" ? "fontSize" : "margin";
  assert(saved.textFlow);
  assert.notEqual(saved.textFlow[field], before.textFlow[field]);
  assert.equal(saved.textFlow[unchanged], before.textFlow[unchanged]);
  await reopenBoard(page, source);
  assert.deepEqual(openBoardLayout(await exportBoard(page)).textFlow, saved.textFlow);
}

async function verifyFontSize(page: Page): Promise<void> {
  const document = await exportDrawing(page);
  const column = document.groups?.find(({ meta }) => meta?.source === "text column");
  assert(column);
  const scene = new Scene(document);
  const ops = scene.groupOps(column.id).map((id) => scene.get(id));
  assert(
    ops.some((op) => op?.kind === "text" && op.style.font.includes("18px")),
    "The restored wrapped paragraph is drawn at the authored size",
  );
}

export async function checkTextFlow(page: Page): Promise<void> {
  const margin = page.getByRole("slider", { name: "Margin", exact: true });
  const size = page.getByRole("slider", { name: "Text size", exact: true });
  assert.equal(await margin.getAttribute("aria-valuenow"), "8");
  await page.evaluate(() => {
    window.playgroundWorld?.setTextFlow({ margin: 15, fontSize: 18 });
  });
  await size.and(page.locator('[aria-valuenow="18"]')).waitFor();
  await margin.press("ArrowRight");
  await page.waitForFunction(
    () => window.playgroundWorld?.readComponent("content:Text%20around%20shapes")?.margin === 16,
  );
  const source = await exportBoard(page);
  assert.deepEqual(openBoardLayout(source).textFlow, { margin: 16, fontSize: 18 });
  await reopenBoard(page, source);
  assert.equal(await margin.getAttribute("aria-valuenow"), "16");
  assert.equal(await size.getAttribute("aria-valuenow"), "18");
  await verifyFontSize(page);
  await verifyDragCommit(page, "Margin", "margin");
  await verifyDragCommit(page, "Text size", "fontSize");
  await page.getByRole("button", { name: "Reset", exact: true }).press("Enter");
  await page.waitForFunction(
    () => window.playgroundWorld?.readComponent("content:Text%20around%20shapes")?.margin === 8,
  );
  assert.deepEqual(openBoardLayout(await exportBoard(page)).textFlow, { margin: 8, fontSize: 14 });
}
