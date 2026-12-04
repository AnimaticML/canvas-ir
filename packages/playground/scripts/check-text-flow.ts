import assert from "node:assert/strict";
import { Scene, deserializeDocument } from "canvas-ir";
import type { Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { exportBoard, reopenBoard } from "./check-playground-files";

async function verifyFontSize(page: Page): Promise<void> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export JSON", exact: true }).press("Enter"),
  ]);
  const document = deserializeDocument(await Bun.file(await download.path()).text());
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
  await page.getByRole("button", { name: "Reset", exact: true }).press("Enter");
  await page.waitForFunction(
    () => window.playgroundWorld?.readComponent("content:Text%20around%20shapes")?.margin === 8,
  );
  assert.deepEqual(openBoardLayout(await exportBoard(page)).textFlow, { margin: 8, fontSize: 14 });
}
