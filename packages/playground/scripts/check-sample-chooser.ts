import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { listSampleComponents } from "../src/world/board-layout";

export async function chooseSample(page: Page, component: string): Promise<void> {
  await page.getByRole("button", { name: "Add sample", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add sample" });
  const select = dialog.getByRole("combobox", { name: "Sample" });
  const options = await select.locator("option").evaluateAll((entries) =>
    entries.map((option) => ({
      component: option.getAttribute("value"),
      label: option.textContent,
    })),
  );
  assert.deepEqual(options, listSampleComponents());
  assert(options.some((option) => option.component === "Star"));
  await select.selectOption(component);
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
}
