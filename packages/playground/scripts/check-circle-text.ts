import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { addBoardSample, openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { exportBoard, reopenBoard } from "./check-playground-files";

const harbor = "sample:harbor";

const wide = "sample:wide";

const overflow = "W".repeat(200);

function authoredCircles(source: string): string {
  const layout = openBoardLayout(source);
  addBoardSample(layout, {
    id: harbor,
    component: "Text in a circle",
    position: { x: 1900, y: 550 },
    text: "Harbor",
  });
  addBoardSample(layout, {
    id: wide,
    component: "Text in a circle",
    position: { x: 2350, y: 550 },
    text: overflow,
  });
  return saveBoardLayout(layout);
}

async function editHarbor(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Edit sample text", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Edit sample text" });
  await dialog.getByRole("combobox", { name: "Circle" }).selectOption(harbor);
  const input = dialog.getByRole("textbox", { name: "Circle text (optional)" });
  assert.equal(await input.inputValue(), "Harbor");
  await input.fill("Marina");
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForFunction(
    (id) => window.playgroundWorld?.readComponent(id)?.text === "Marina",
    harbor,
  );
}

export async function checkCircleText(page: Page): Promise<void> {
  await reopenBoard(page, authoredCircles(await exportBoard(page)));
  const first = openBoardLayout(await exportBoard(page));
  const clipped = page.locator(`[data-node="${wide}/text-overflow"]`);
  await clipped.getByText("Text clipped", { exact: true }).waitFor();
  assert.equal(await page.locator(`[data-node="${harbor}/text-overflow"]`).count(), 0);
  await editHarbor(page);
  await reopenBoard(page, await exportBoard(page));
  await page
    .locator(`[data-node^="${harbor}/"]`)
    .filter({ hasText: /^Marina$/u })
    .waitFor();
  await clipped.getByText("Text clipped", { exact: true }).waitFor();
  const reopened = openBoardLayout(await exportBoard(page));
  const { [harbor]: edited, [wide]: other } = reopened.samples;
  assert.deepEqual(edited, { ...first.samples[harbor], text: "Marina" });
  assert.deepEqual(other, first.samples[wide]);
  assert.equal(other?.text, overflow);
  await page.evaluate((id) => window.playgroundWorld?.setSampleText(id, "West"), wide);
  await clipped.waitFor({ state: "detached" });
}
