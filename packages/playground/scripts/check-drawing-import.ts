import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

async function worldAutosave(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem("canvasIrPlaygroundWorld"));
}

export async function checkInvalidDrawingImport(page: Page): Promise<void> {
  const activeSource = await exportBoard(page);
  const activeSave = await worldAutosave(page);
  assert(activeSave);
  const invalid = openBoardLayout(activeSource);
  invalid.drawings = [{ version: 1, groups: [{ id: "first" }, { id: "second" }], ops: [] }];
  const confirmations: string[] = [];
  page.on("dialog", (dialog) => {
    confirmations.push(dialog.message());
    void dialog.dismiss();
  });
  await chooseBoardFile(page, saveBoardLayout(invalid));
  await page
    .getByRole("alert")
    .filter({ hasText: "A Playground drawing needs one named root group" })
    .waitFor();
  assert.deepEqual(confirmations, []);
  assert.equal(await exportBoard(page), activeSource);
  assert.equal(await worldAutosave(page), activeSave);
}
