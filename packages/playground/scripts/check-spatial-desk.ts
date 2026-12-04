import assert from "node:assert/strict";
import { join } from "node:path";
import type { Matrix2D, Point, Scene } from "canvas-ir";
import type { Browser, CDPSession, Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

declare global {
  interface Window {
    readonly canvasIrFloor: { view(): Matrix2D; scene(): Scene };
  }
}

const movedId = "work:ride";

const otherId = "work:ride-reference";

function spot(page: Page, point: Point): Promise<Point> {
  return page.evaluate(({ x, y }) => {
    const matrix = window.canvasIrFloor.view();
    return { x: x * matrix.a + matrix.e, y: y * matrix.d + matrix.f };
  }, point);
}

function view(page: Page): Promise<Matrix2D> {
  return page.evaluate(() => window.canvasIrFloor.view());
}

async function screenshot(page: Page, name: string): Promise<void> {
  const directory = process.env.SPATIAL_DESK_CAPTURE_DIR;
  if (directory) {
    await page.screenshot({ path: join(directory, `${name}.png`) });
  }
}

async function pinch(touch: CDPSession, center: Point): Promise<void> {
  for (const radius of [20, 35, 55, 75]) {
    await touch.send("Input.dispatchTouchEvent", {
      type: radius === 20 ? "touchStart" : "touchMove",
      touchPoints: [
        { x: center.x, y: center.y - radius, id: 0 },
        { x: center.x, y: center.y + radius, id: 1 },
      ],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function zoomToWork(page: Page, touch?: CDPSession): Promise<void> {
  const overview = await view(page);
  const point = await spot(page, { x: 150, y: 119 });
  if (touch) {
    await pinch(touch, point);
    await page.touchscreen.tap(point.x, point.y);
  } else {
    await page.mouse.move(point.x, point.y);
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -440);
    await page.keyboard.up("Control");
    await page.mouse.click(point.x, point.y);
  }
  await page.waitForFunction((scale) => window.canvasIrFloor.view().a > scale, overview.a);
  await page.getByRole("status").filter({ hasText: "Pelican Ride" }).waitFor();
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  assert.deepEqual(await view(page), overview);
}

async function dragTouch(touch: CDPSession, start: Point, end: Point): Promise<void> {
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  for (let step = 1; step <= 12; step += 1) {
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: start.x + ((end.x - start.x) * step) / 12,
          y: start.y + ((end.y - start.y) * step) / 12,
        },
      ],
    });
  }
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

async function moveRide(page: Page, touch?: CDPSession): Promise<void> {
  const start = await spot(page, { x: 150, y: 119 });
  const end = await spot(page, { x: 502, y: 204 });
  if (touch) {
    await dragTouch(touch, start, end);
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await page.mouse.up();
  }
  await page.waitForFunction(
    (id) => (window.canvasIrFloor.scene().bounds(id)?.x ?? 0) > 350,
    movedId,
  );
  await page.getByRole("status").filter({ hasText: "Pelican Ride" }).waitFor();
}

async function openAndReturn(page: Page, device: string): Promise<void> {
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.waitForFunction((id) => {
    const bounds = window.canvasIrFloor.scene().bounds(id);
    if (!bounds) {
      return false;
    }
    const scale = Math.min(
      1,
      (innerWidth - 120) / bounds.width,
      (innerHeight - 120) / bounds.height,
    );
    const matrix = window.canvasIrFloor.view();
    const left = innerWidth / 2 - scale * (bounds.x + bounds.width / 2);
    const top = innerHeight / 2 - scale * (bounds.y + bounds.height / 2);
    return matrix.a === scale && matrix.e === left && matrix.f === top;
  }, movedId);
  const focused = await view(page);
  await screenshot(page, `spatial-desk-${device}-focused`);
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Work viewer" });
  const frame = dialog.frameLocator("iframe");
  await frame.locator("canvas").first().waitFor();
  const document = page.frames().find((candidate) => candidate.url().endsWith("/game.html"));
  assert(document, "the card opens the native Pelican Ride viewer");
  await dialog.getByRole("button", { name: "Return to desk" }).click();
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await view(page), focused);
  await page.getByRole("status").filter({ hasText: "Pelican Ride" }).waitFor();
}

async function checkFreshImport(browser: Browser, url: URL, source: string): Promise<void> {
  const page = await browser.newPage();
  try {
    await page.goto(url.href);
    await page.waitForFunction(() => window.playgroundWorld !== undefined);
    const original = openBoardLayout(await exportBoard(page));
    const moved = openBoardLayout(source);
    assert((moved.works[movedId]?.position.x ?? 0) > 350);
    assert.equal(moved.works[movedId]?.target, original.works[movedId]?.target);
    assert.deepEqual(moved.works[otherId], original.works[otherId]);
    assert.equal(moved.works[movedId]?.target, moved.works[otherId]?.target);
    page.once("dialog", (dialog) => {
      void dialog.accept();
    });
    await chooseBoardFile(page, source);
    await page.waitForFunction(
      (id) => (window.canvasIrFloor.scene().bounds(id)?.x ?? 0) > 350,
      movedId,
    );
    assert.deepEqual(openBoardLayout(await exportBoard(page)).works, moved.works);
  } finally {
    await page.close();
  }
}

async function walkDesk(page: Page, device: string, touch?: CDPSession): Promise<string> {
  await page.waitForFunction(() => window.playgroundWorld !== undefined);
  const overview = await view(page);
  const left = await spot(page, { x: 0, y: 0 });
  const right = await spot(page, { x: 672, y: 370 });
  const viewport = page.viewportSize();
  assert(viewport && left.x > 0 && right.x < viewport.width && right.y < viewport.height);
  assert(overview.a <= 1);
  await screenshot(page, `spatial-desk-${device}-overview`);
  await zoomToWork(page, touch);
  await moveRide(page, touch);
  await openAndReturn(page, device);
  return exportBoard(page);
}

export async function checkSpatialDesk(browser: Browser, url: URL): Promise<void> {
  for (const phone of [false, true]) {
    const device = phone ? "phone" : "desktop";
    const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 760 };
    const page = await browser.newPage({ viewport, isMobile: phone, hasTouch: phone });
    try {
      const response = await page.goto(url.href);
      assert(response?.ok());
      const touch = phone ? await page.context().newCDPSession(page) : undefined;
      await checkFreshImport(browser, url, await walkDesk(page, device, touch));
      console.log(`Verified spatial desk on ${device} at ${url.href}`);
    } finally {
      await page.close();
    }
  }
}
