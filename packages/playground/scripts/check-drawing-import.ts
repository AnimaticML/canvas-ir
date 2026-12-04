import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { IRDocument } from "canvas-ir";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

async function worldAutosave(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem("canvasIrPlaygroundWorld"));
}

export async function checkInvalidDrawingImport(page: Page): Promise<void> {
  const multiRoot: IRDocument = {
    version: 1,
    groups: [{ id: "first" }, { id: "second" }],
    ops: [],
  };
  await verifyRejectedDrawings(page, {
    drawings: [multiRoot],
    message: "A Playground drawing needs one named root group",
  });
  await verifyRejectedDrawings(page, {
    drawings: [
      { version: 1, groups: [{ id: "a" }, { id: "part", parent: "a" }], ops: [] },
      { version: 1, groups: [{ id: "a/part" }], ops: [] },
    ],
    message: "Playground drawings share scene ID a/part",
  });
}

async function verifyRejectedDrawings(
  page: Page,
  { drawings, message }: { drawings: IRDocument[]; message: string },
): Promise<void> {
  const activeSource = await exportBoard(page);
  const activeSave = await worldAutosave(page);
  assert(activeSave);
  const invalid = openBoardLayout(activeSource);
  invalid.drawings = drawings;
  const confirmations: string[] = [];
  page.once("dialog", (dialog) => {
    confirmations.push(dialog.message());
    void dialog.dismiss();
  });
  await chooseBoardFile(page, saveBoardLayout(invalid));
  await page.getByRole("alert").filter({ hasText: message }).waitFor();
  assert.deepEqual(confirmations, []);
  assert.equal(await exportBoard(page), activeSource);
  assert.equal(await worldAutosave(page), activeSave);
}
