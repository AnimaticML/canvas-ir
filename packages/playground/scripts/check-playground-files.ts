import type { Page } from "playwright-core";
import { deserializeDocument } from "canvas-ir";
import type { Matrix2D, Scene } from "canvas-ir";

declare global {
  interface Window {
    readonly canvasIrFloor: { view(): Matrix2D; scene(): Scene };
  }
}

export async function exportBoard(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save Playground .world" }).press("Enter"),
  ]);
  return Bun.file(await download.path()).text();
}

export async function exportDrawing(page: Page) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Export Canvas IR", exact: true }).press("Enter"),
  ]);
  return deserializeDocument(await Bun.file(await download.path()).text());
}

export async function reopenBoard(page: Page, source: string): Promise<void> {
  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.reload();
  await page.waitForFunction(() => window.playgroundWorld !== undefined);
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await chooseBoardFile(page, source);
  await page.waitForFunction(() => window.playgroundWorld?.list().includes("agent-stamp"));
}

export async function chooseBoardFile(page: Page, source: string): Promise<void> {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Open Playground .world" }).press("Enter"),
  ]);
  await chooser.setFiles({
    name: "playground-board.world",
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
}
