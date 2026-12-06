import assert from "node:assert/strict";
import { colorPairs } from "@canvas-ir/toolkit/theme";
import type { Page } from "playwright-core";
import { exportBoard } from "./check-playground-files";

const ride = "work:ride";

async function selectWork(page: Page): Promise<void> {
  const point = await page.evaluate((id) => {
    const floor = window.canvasIrFloor;
    const bounds = floor.scene().bounds(id);
    if (!bounds) {
      throw new Error("The work is missing");
    }
    const matrix = floor.view();
    return { x: bounds.x * matrix.a + matrix.e + 20, y: bounds.y * matrix.d + matrix.f + 20 };
  }, ride);
  await page.mouse.click(point.x, point.y);
  await page.getByRole("status").filter({ hasText: "Pelican Ride" }).waitFor();
}

function workPaint(page: Page): Promise<string> {
  return page.evaluate((id) => {
    const scene = window.canvasIrFloor.scene();
    return JSON.stringify(scene.document.ops.filter((op) => scene.groupChain(op.id).includes(id)));
  }, ride);
}

async function outline(page: Page): Promise<string> {
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await page.evaluate(() => new Promise(requestAnimationFrame));
  return await page.locator("#overlay").evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) {
      throw new Error("The board overlay is missing");
    }
    return canvas.toDataURL();
  });
}

export async function checkPlaygroundTheme(page: Page): Promise<void> {
  await page.waitForFunction(() => window.playgroundWorld !== undefined);
  await page.emulateMedia({ colorScheme: "light" });
  await selectWork(page);
  const source = await exportBoard(page);
  const view = await page.evaluate(() => window.canvasIrFloor.view());
  const lightOutline = await outline(page);
  assert((await workPaint(page)).toUpperCase().includes(colorPairs.light.blue.bg));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.waitForFunction(
    (ink) => document.documentElement.style.getPropertyValue("--toolkit-accent") === ink,
    colorPairs.dark.blue.fg,
  );
  assert.notEqual(await outline(page), lightOutline);
  assert((await workPaint(page)).toUpperCase().includes(colorPairs.dark.blue.bg));
  assert.deepEqual(await page.evaluate(() => window.canvasIrFloor.view()), view);
  assert.equal(await page.locator("#desk-selection").textContent(), "Pelican Ride");
  assert(await page.getByRole("button", { name: "Open", exact: true }).isEnabled());
  assert.equal(await exportBoard(page), source);
}
