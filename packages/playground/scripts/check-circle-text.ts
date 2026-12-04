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
  await dialog
    .getByRole("option", { name: "Harbor — sample:harbor", exact: true })
    .waitFor({ state: "attached" });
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

async function verifyEditConflicts(page: Page): Promise<void> {
  const result = await page.evaluate(
    async ({ harbor, wide }) => {
      const world = window.playgroundWorld;
      const unchanged = world?.readComponent(wide);
      if (!world || !unchanged) {
        throw new Error("Expected two mounted circles");
      }
      const edit = world.setSampleText(harbor, "Pier");
      world.moveSample(wide, unchanged.position);
      await edit;
      const afterSync = world.readComponent(harbor)?.text;
      const competing = await Promise.allSettled([
        world.setSampleText(harbor, "Dock"),
        world.setSampleText(harbor, "Quay"),
      ]);
      const pending = world.setSampleText(wide, "East");
      world.removeSample(wide);
      const [deleted] = await Promise.allSettled([pending]);
      return {
        afterSync,
        competing: competing.map(({ status }) => status),
        label: world.readComponent(harbor)?.text,
        deleted: deleted.status,
        restored: world.readComponent(wide),
      };
    },
    { harbor, wide },
  );
  assert.deepEqual(result, {
    afterSync: "Pier",
    competing: ["fulfilled", "rejected"],
    label: "Dock",
    deleted: "rejected",
    restored: undefined,
  });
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
  await verifyEditConflicts(page);
}
