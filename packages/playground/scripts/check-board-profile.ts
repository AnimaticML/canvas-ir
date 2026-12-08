import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { chooseBoardFile } from "./check-playground-files";

interface End {
  readonly key?: string;
  readonly x: number;
  readonly y: number;
}

async function connectorFrom(page: Page): Promise<End | undefined> {
  return page.evaluate(() => {
    const link = window.playgroundWorld?.read("link");
    const meta = link?.groups?.find(({ id }) => id === "link")?.meta;
    return (meta?.connector as { from?: End } | undefined)?.from;
  });
}

async function arrowFollows(page: Page, below: number): Promise<End | undefined> {
  let from = await connectorFrom(page);
  for (let tries = 0; tries < 50 && (from?.y ?? 0) <= below; tries += 1) {
    await page.waitForTimeout(100);
    from = await connectorFrom(page);
  }
  assert((from?.y ?? 0) > below, "The arrow is drawn again to the moved note");
  return from;
}

/**
 * Opens the board-profile fixture after the World editor moved its note: the
 * board reports what it keeps, draws the note in its new place, and the arrow
 * that holds the note by key is drawn again to it.
 */
export async function checkBoardProfile(page: Page): Promise<void> {
  const fixture = await Bun.file(
    new URL("../fixtures/board-profile.world", import.meta.url),
  ).text();
  const authoring = new AuthoringDocument(fixture);
  authoring.move("drawing:note", { x: 0, y: 300 });
  let question = "";
  page.once("dialog", (dialog) => {
    question = dialog.message();
    void dialog.accept();
  });
  await Promise.all([page.waitForEvent("load"), chooseBoardFile(page, authoring.exportSource())]);
  await page.waitForFunction(() => window.playgroundWorld?.list().includes("link"));
  assert.match(question, /photo-frame: kind "image" is not a board component/);
  const note = await page.evaluate(() => window.playgroundWorld?.read("note")?.ops[0]?.transform);
  assert.equal(note?.f, 300);
  const from = await arrowFollows(page, 300);
  assert.equal(from?.key, "board:note");
}
