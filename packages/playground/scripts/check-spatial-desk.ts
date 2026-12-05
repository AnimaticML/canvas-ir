import assert from "node:assert/strict";
import { join } from "node:path";
import { fromMeta } from "@canvas-ir/toolkit";
import type { Connector } from "@canvas-ir/toolkit";
import type { IRDocument, Matrix2D, Point } from "canvas-ir";
import type { Browser, CDPSession, Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { checkDeskFind } from "./check-desk-find";
import { checkDeskAuthoring } from "./check-desk-authoring";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

const movedId = "work:ride";

const otherId = "work:ride-reference";

const lightingId = "work:lighting";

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

async function drag(page: Page, points: { from: Point; to: Point }, touch?: CDPSession) {
  const start = await spot(page, points.from);
  const end = await spot(page, points.to);
  if (touch) {
    await dragTouch(touch, start, end);
  } else {
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 12 });
    await page.mouse.up();
  }
}

function deskArrow(drawings: readonly IRDocument[] | null): Connector {
  const arrows = (drawings ?? []).flatMap(({ groups }) =>
    (groups ?? []).map(({ meta }) => fromMeta(meta)).filter((item) => item?.kind === "arrow"),
  );
  assert.equal(arrows.length, 1);
  const [arrow] = arrows;
  assert(arrow);
  assert.equal(arrow.from.key, `board:${movedId}`);
  assert.equal(arrow.to?.key, `board:${lightingId}`);
  return arrow;
}

async function linkWorks(page: Page, touch?: CDPSession): Promise<Connector> {
  const arrow = page.getByRole("button", { name: "Arrow", exact: true });
  await arrow.click();
  assert.equal(await arrow.getAttribute("aria-pressed"), "true");
  await drag(page, { from: { x: 150, y: 119 }, to: { x: 502, y: 119 } }, touch);
  await arrow.click();
  assert.equal(await arrow.getAttribute("aria-pressed"), "false");
  return deskArrow(openBoardLayout(await exportBoard(page)).drawings);
}

async function moveRide(page: Page, touch?: CDPSession): Promise<void> {
  await drag(page, { from: { x: 150, y: 119 }, to: { x: 502, y: 218 } }, touch);
  await page.waitForFunction(
    (id) => (window.canvasIrFloor.scene().bounds(id)?.x ?? 0) > 350,
    movedId,
  );
  await page.getByRole("status").filter({ hasText: "Pelican Ride" }).waitFor();
}

async function openViewer(page: Page, path: string): Promise<void> {
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Work viewer" });
  await dialog.frameLocator("iframe").locator("canvas").first().waitFor();
  assert(
    page.frames().some((frame) => frame.url().endsWith(path)),
    `the card opens ${path}`,
  );
  await dialog.getByRole("button", { name: "Return to desk" }).click();
  await dialog.waitFor({ state: "hidden" });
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
  await openViewer(page, "/game.html");
  assert.deepEqual(await view(page), focused);
  await page.getByRole("status").filter({ hasText: "Pelican Ride" }).waitFor();
}

async function checkReopenedArrow(page: Page, source: string): Promise<void> {
  const moved = openBoardLayout(source);
  const reopened = openBoardLayout(await exportBoard(page));
  assert.deepEqual(reopened.works, moved.works);
  const arrow = deskArrow(reopened.drawings);
  assert.deepEqual(arrow, deskArrow(moved.drawings));
  await drag(page, { from: { x: 502, y: 218 }, to: { x: 450, y: 218 } });
  const edited = openBoardLayout(await exportBoard(page));
  assert.notDeepEqual(deskArrow(edited.drawings).from, arrow.from);
  assert.deepEqual(edited.works[otherId], moved.works[otherId]);
  await openViewer(page, "/game.html");
  const lighting = await spot(page, { x: 502, y: 119 });
  await page.mouse.click(lighting.x, lighting.y);
  await openViewer(page, "/lighting.html");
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
      (id) => window.playgroundWorld && (window.canvasIrFloor.scene().bounds(id)?.x ?? 0) > 350,
      movedId,
    );
    await checkReopenedArrow(page, source);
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
  const arrow = await linkWorks(page, touch);
  await moveRide(page, touch);
  await openAndReturn(page, device);
  const source = await exportBoard(page);
  assert.notDeepEqual(deskArrow(openBoardLayout(source).drawings).from, arrow.from);
  return source;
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
  await checkDeskAuthoring(browser, url);
  await checkDeskFind(browser, url);
}
