import assert from "node:assert/strict";
import type { Page } from "playwright-core";

const anchors = [
  [70, 42],
  [380, 65],
  [420, 270],
  [37, 263],
] as const;

function installSyntheticCamera(anchors: readonly (readonly [number, number])[]): void {
  const board = Object.assign(document.createElement("canvas"), { width: 520, height: 380 });
  const context = board.getContext("2d");
  if (!context) {
    throw new Error("Expected a camera fixture canvas");
  }
  context.imageSmoothingEnabled = false;
  const markers = document.querySelectorAll<HTMLCanvasElement>("#tabletop-sheet canvas");
  const camera = document.documentElement.dataset;
  const piece = markers[4];
  if (!piece) {
    throw new Error("Expected a movable marker");
  }
  const draw = (): void => {
    context.fillStyle = "white";
    context.fillRect(0, 0, board.width, board.height);
    for (const [index, [x, y]] of anchors.entries()) {
      const marker = markers[index];
      if (marker && (index !== 0 || camera.anchor !== "missing")) {
        context.drawImage(marker, x, y, 66, 66);
      }
    }
    if (camera.piece !== "missing") {
      context.drawImage(piece, Number(camera.pieceX ?? 347), Number(camera.pieceY ?? 155), 66, 66);
    }
  };
  navigator.mediaDevices.getUserMedia = () => {
    const stream = board.captureStream(15);
    draw();
    const timer = setInterval(() => {
      if (stream.active) {
        draw();
        return;
      }
      clearInterval(timer);
    }, 70);
    return Promise.resolve(stream);
  };
}

async function showPiece(page: Page, visible: boolean): Promise<void> {
  await page.evaluate((found) => {
    document.documentElement.dataset.piece = found ? "visible" : "missing";
  }, visible);
}

async function moveAcrossGoalEdge(page: Page): Promise<void> {
  await page.locator("#tabletop-overlay polygon").evaluate((outline) => {
    if (!(outline instanceof SVGPolygonElement)) {
      throw new Error("Expected the projected goal");
    }
    const top = outline.points.getItem(0);
    const bottom = outline.points.getItem(3);
    const camera = document.documentElement.dataset;
    camera.pieceX = String(Math.round((top.x + bottom.x) / 2) - 33 - 7);
    camera.pieceY = String(Math.round((top.y + bottom.y) / 2) - 33);
  });
  await page
    .getByText("Piece found. Slide it to the right-center goal area.", { exact: true })
    .waitFor();
  assert(await page.locator("#tabletop-confirm").isDisabled());
  await page.evaluate(() => {
    const camera = document.documentElement.dataset;
    camera.pieceX = String(Number(camera.pieceX) + 14);
  });
  await page.locator("#tabletop-confirm:enabled").waitFor();
}

async function checkOverlay(page: Page): Promise<void> {
  const outline = page.locator("#tabletop-overlay polygon");
  const piece = page.locator("#tabletop-overlay circle");
  await outline.waitFor();
  await piece.waitFor();
  await moveAcrossGoalEdge(page);
  await page.locator("video#tabletop-video").evaluate((video: HTMLVideoElement) => {
    video.pause();
  });
  await outline.waitFor({ state: "hidden" });
  await piece.waitFor({ state: "hidden" });
  assert(await page.locator("#tabletop-confirm").isDisabled());
  await page.locator("video#tabletop-video").evaluate((video: HTMLVideoElement) => video.play());
  await page.locator("#tabletop-confirm:enabled").waitFor();
  await page.evaluate(() => {
    document.documentElement.dataset.anchor = "missing";
  });
  await outline.waitFor({ state: "hidden" });
  await piece.waitFor({ state: "hidden" });
  assert(await page.locator("#tabletop-confirm").isDisabled());
  await page.evaluate(() => {
    delete document.documentElement.dataset.anchor;
  });
  await page.locator("#tabletop-confirm:enabled").waitFor();
}

async function startTabletop(page: Page): Promise<void> {
  await page.getByRole("heading", { name: "Marked tabletop piece" }).waitFor();
  const confirm = page.getByRole("button", { name: "Confirm marked move" });
  assert(await confirm.isDisabled());
  await page.getByRole("button", { name: "Show marker sheet" }).click();
  await page.getByText("Marker 10", { exact: true }).waitFor();
  assert.equal(await page.locator("#tabletop-sheet canvas").count(), 5);
  assert(await page.locator("#tabletop-video").isHidden());
  await page.evaluate(installSyntheticCamera, anchors);
  await page.getByRole("button", { name: "Start phone camera" }).click();
  await page.getByText("Goal found. Confirm the marked move.", { exact: true }).waitFor();
}

export async function checkTabletop(page: Page): Promise<void> {
  await startTabletop(page);
  const confirm = page.getByRole("button", { name: "Confirm marked move" });
  await checkOverlay(page);
  await showPiece(page, false);
  await page.getByText("Keep all four anchors and marker 10 in view.", { exact: true }).waitFor();
  assert(await confirm.isDisabled());
  assert(await page.locator("#tabletop-overlay polygon").isVisible());
  assert(await page.locator("#tabletop-overlay circle").isHidden());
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

export async function checkImportedTabletop(page: Page, board: Buffer): Promise<void> {
  const url = new URL(page.url());
  url.search = "?tabletop";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url.href);
  await startTabletop(page);
  const video = page.locator("video#tabletop-video");
  await video.evaluate((element: HTMLVideoElement) => {
    element.pause();
  });
  await page.getByLabel("Open play board").setInputFiles({
    name: "custom-board.world",
    mimeType: "text/plain",
    buffer: board,
  });
  await page.getByText("Marker 10 → sled. Goal zone → dock.", { exact: true }).waitFor();
  await page.getByText("Waiting for a new camera frame.", { exact: true }).waitFor();
  const confirm = page.getByRole("button", { name: "Confirm marked move" });
  assert(await confirm.isDisabled());
  assert(await page.locator("#tabletop-overlay circle").isHidden());
  const state = page.locator("#review-result");
  await state.getByText(/"id": "sled"/).waitFor();
  assert.match(await state.innerText(), /"outcomes": \[\]/);
  await video.evaluate((element: HTMLVideoElement) => element.play());
  await confirm.click();
  await page.getByRole("button", { name: "Run 120 ticks" }).click();
  await state.getByText(/"status": "accepted"/).waitFor();
  await page.getByRole("button", { name: "Stop camera" }).click();
}
