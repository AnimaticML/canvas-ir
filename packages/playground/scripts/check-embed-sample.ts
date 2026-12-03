import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { exportBoard, reopenBoard } from "./check-playground-files";
import { chooseSample } from "./check-sample-chooser";

async function submitName(page: Page, id: string, name: string): Promise<void> {
  const form = page.locator(`form[data-embed-op^="${id}/"]`);
  const nameField = form.getByRole("textbox", { name: "Name" });
  assert.equal(await nameField.inputValue(), "");
  await nameField.fill(name);
  await nameField.press("Enter");
  await form.getByText(`Hello, ${name}`, { exact: true }).waitFor();
}

export async function checkEmbedSample(page: Page): Promise<void> {
  await chooseSample(page, "HTML and 3D");
  await page.locator('form[data-embed-op^="sample:"]').waitFor();
  const layout = openBoardLayout(await exportBoard(page));
  const sample = Object.values(layout.samples).find(({ component }) => component === "HTML and 3D");
  assert(sample);
  const { id } = sample;
  await submitName(page, id, "Riley");
  const position = { x: 1400, y: 1350 };
  assert(
    await page.evaluate(({ id, position }) => window.playgroundWorld?.moveSample(id, position), {
      id,
      position,
    }),
  );
  const source = await exportBoard(page);
  assert.deepEqual(openBoardLayout(source).samples[id], { ...sample, position });
  await reopenBoard(page, source);
  await page.locator(`canvas[data-embed-op^="${id}/"]`).waitFor();
  await submitName(page, id, "Alex");
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), id));
  await page.locator(`[data-embed-op^="${id}/"]`).first().waitFor({ state: "detached" });
  assert.equal(openBoardLayout(await exportBoard(page)).samples[id], undefined);
  assert.equal(await page.locator("form[data-embed-op]").count(), 1);
}
