import assert from "node:assert/strict";
import type { Page } from "playwright-core";

async function syntheticCamera(page: Page): Promise<void> {
  await page.evaluate(() => {
    const board = Object.assign(document.createElement("canvas"), { width: 520, height: 380 });
    const context = board.getContext("2d");
    if (!context) {
      throw new Error("Expected a camera fixture canvas");
    }
    context.imageSmoothingEnabled = false;
    const markers = Array.from(
      document.querySelectorAll<HTMLCanvasElement>("#tabletop-sheet canvas"),
    );
    const columns = [46, 406, 406, 46, 347];
    const rows = [42, 42, 268, 268, 155];
    const draw = (): void => {
      context.fillStyle = "white";
      context.fillRect(0, 0, board.width, board.height);
      for (const [index, marker] of markers.entries()) {
        const x = columns[index];
        const y = rows[index];
        const missing = index === 4 && document.documentElement.dataset.piece === "missing";
        if (x !== undefined && y !== undefined && !missing) {
          context.drawImage(marker, x, y, 66, 66);
        }
      }
    };
    navigator.mediaDevices.getUserMedia = () => {
      const stream = board.captureStream(15);
      draw();
      const timer = setInterval(() => {
        if (stream.active) {
          draw();
        } else {
          clearInterval(timer);
        }
      }, 70);
      return Promise.resolve(stream);
    };
  });
}

async function showPiece(page: Page, visible: boolean): Promise<void> {
  await page.evaluate((found) => {
    document.documentElement.dataset.piece = found ? "visible" : "missing";
  }, visible);
}

export async function checkTabletop(page: Page): Promise<void> {
  await page.getByRole("heading", { name: "Marked tabletop piece" }).waitFor();
  const confirm = page.getByRole("button", { name: "Confirm marked move" });
  assert(await confirm.isDisabled());
  await page.getByRole("button", { name: "Show marker sheet" }).click();
  await page.getByText("Marker 10", { exact: true }).waitFor();
  assert.equal(await page.locator("#tabletop-sheet canvas").count(), 5);
  assert(await page.locator("#tabletop-video").isHidden());
  await syntheticCamera(page);
  await page.getByRole("button", { name: "Start phone camera" }).click();
  await page.getByText("Goal found. Confirm the marked move.", { exact: true }).waitFor();
  await showPiece(page, false);
  await page.getByText("Keep all four anchors and marker 10 in view.", { exact: true }).waitFor();
  assert(await confirm.isDisabled());
  await showPiece(page, true);
  await confirm.click();
  await showPiece(page, false);
  await page.getByText("Keep all four anchors and marker 10 in view.", { exact: true }).waitFor();
  await showPiece(page, true);
  await page.getByText("Piece found. Move it out of the goal to rearm.", { exact: true }).waitFor();
  assert(await confirm.isDisabled());
  await page.getByRole("button", { name: "Run 120 ticks" }).click();
  const state = page.locator("#review-result");
  await state.getByText(/"status": "completed"/).waitFor();
  assert.match(await state.innerText(), /"tick": 80,\s+"status": "completed"/);
  assert.doesNotMatch(await state.innerText(), /"move-2"/);
  await page.getByRole("button", { name: "Stop camera" }).click();
  assert(await page.locator("#tabletop-video").isHidden());
}
