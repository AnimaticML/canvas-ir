import assert from "node:assert/strict";
import type { Browser, Page } from "playwright-core";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { workPlacement } from "../src/world/work-placement";
import { chooseBoardFile, exportBoard } from "./check-playground-files";
import { checkWorkInventory } from "./check-world-inventory";

const ride = "work:ride";

const farRide = "work:ride-reference";

const lighting = "work:lighting";

async function loadSpreadDesk(page: Page): Promise<string> {
  const layout = openBoardLayout(await exportBoard(page));
  layout.works[farRide] = workPlacement(farRide, { x: 12_000, y: 500 }, "pelican-ride");
  layout.works[lighting] = workPlacement(lighting, { x: 22, y: 175 }, "lighting");
  layout.works["work:breakable"] = workPlacement(
    "work:breakable",
    { x: 8000, y: 0 },
    "breakable-wall",
  );
  const missing = workPlacement("work:unavailable", { x: 11_000, y: 30 }, "missing-pelican-ride");
  layout.works[missing.id] = missing;
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await chooseBoardFile(page, saveBoardLayout(layout));
  await page.waitForFunction(
    () => window.playgroundWorld && window.canvasIrFloor.scene().bounds("work:unavailable"),
  );
  return exportBoard(page);
}

async function selectFoundWork(page: Page, id: string, phone: boolean): Promise<void> {
  const find = page.getByRole("button", { name: "Find work" });
  await (phone ? find.tap() : find.press("Enter"));
  const dialog = page.getByRole("dialog", { name: "Find work" });
  const input = dialog.getByLabel("Work title");
  assert(await input.evaluate((node) => document.activeElement === node));
  await input.fill("unavailable");
  await dialog.getByText("No matching works").waitFor();
  await input.fill("pELICAN rIDE");
  assert.equal(await dialog.locator("[data-placement-id]").count(), 2);
  const result = dialog.locator(`[data-placement-id="${id}"]`);
  assert.match(await result.innerText(), id === farRide ? /12000\.0/ : /22\.0/);
  if (phone) {
    await result.tap();
  } else {
    await page.keyboard.press("Tab");
    if (id === farRide) {
      await page.keyboard.press("Tab");
    }
    assert(await result.evaluate((node) => document.activeElement === node));
    await page.keyboard.press("Enter");
  }
  await dialog.waitFor({ state: "hidden" });
  await waitForReadableWork(page, id);
}

async function waitForReadableWork(page: Page, id: string): Promise<void> {
  await page.waitForFunction((placement) => {
    const bounds = window.canvasIrFloor.scene().bounds(placement);
    if (!bounds) {
      return false;
    }
    const scale = Math.min(
      1,
      (innerWidth - 120) / bounds.width,
      (innerHeight - 120) / bounds.height,
    );
    const view = window.canvasIrFloor.view();
    const left = innerWidth / 2 - scale * (bounds.x + bounds.width / 2);
    const top = innerHeight / 2 - scale * (bounds.y + bounds.height / 2);
    return (
      scale > 0.9 &&
      Math.abs(view.a - scale) < 1e-10 &&
      Math.abs(view.e - left) < 1e-7 &&
      Math.abs(view.f - top) < 1e-7
    );
  }, id);
}

async function checkOpenFromSearch(page: Page): Promise<void> {
  const before = await page.evaluate(() => window.canvasIrFloor.view());
  await page.getByRole("button", { name: "Open", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Work viewer" });
  await dialog.frameLocator("iframe").locator("canvas").first().waitFor();
  assert(page.frames().some((frame) => frame.url().endsWith("/game.html")));
  await dialog.getByRole("button", { name: "Return to desk" }).click();
  await dialog.waitFor({ state: "hidden" });
  const after = await page.evaluate(() => window.canvasIrFloor.view());
  assert(Math.abs(after.a - before.a) < 1e-10);
  assert(Math.abs(after.e - before.e) < 1e-7 && Math.abs(after.f - before.f) < 1e-7);
  assert.equal(await page.locator("#desk-selection").innerText(), "Pelican Ride");
  await page.getByRole("button", { name: "Overview", exact: true }).click();
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.waitForFunction((expected) => {
    const current = window.canvasIrFloor.view();
    return (
      Math.abs(current.a - expected.a) < 1e-10 &&
      Math.abs(current.e - expected.e) < 1e-7 &&
      Math.abs(current.f - expected.f) < 1e-7
    );
  }, before);
}

async function checkPairFocus(page: Page): Promise<void> {
  const second = await page.evaluate((id) => {
    const box = window.canvasIrFloor.scene().bounds(id);
    const view = window.canvasIrFloor.view();
    return (
      box && {
        x: (box.x + box.width / 2) * view.a + view.e,
        y: (box.y + box.height / 2) * view.d + view.f,
      }
    );
  }, lighting);
  assert(second);
  await page.keyboard.down("Shift");
  await page.mouse.click(second.x, second.y);
  await page.keyboard.up("Shift");
  await page.getByText("2 works selected", { exact: true }).waitFor();
  assert(await page.getByRole("button", { name: "Open", exact: true }).isDisabled());
  await page.getByRole("button", { name: "Focus", exact: true }).click();
  await page.waitForFunction(
    (ids) => {
      const boxes = ids.flatMap((id) => window.canvasIrFloor.scene().bounds(id) ?? []);
      const [first, second, far] = boxes;
      const { a: scale, d: vertical, e: left, f: top } = window.canvasIrFloor.view();
      return (
        first &&
        second &&
        far &&
        scale > 0.9 &&
        first.y * vertical + top > 0 &&
        (second.y + second.height) * vertical + top < innerHeight &&
        Math.abs(((first.y + second.y + second.height) / 2) * vertical + top - innerHeight / 2) <
          0.1 &&
        far.x * scale + left > innerWidth
      );
    },
    [ride, lighting, farRide],
  );
}

export async function checkDeskFind(browser: Browser, url: URL): Promise<void> {
  for (const phone of [false, true]) {
    const viewport = phone ? { width: 390, height: 844 } : { width: 1280, height: 760 };
    const page = await browser.newPage({ viewport, isMobile: phone, hasTouch: phone });
    try {
      await page.goto(url.href);
      await checkFoundWorks(page, phone);
    } finally {
      await page.close();
    }
  }
  console.log(`Verified desk lookup and pair focus at ${url.href}`);
}

async function checkFoundWorks(page: Page, phone: boolean): Promise<void> {
  await page.waitForFunction(() => window.playgroundWorld !== undefined);
  const before = await loadSpreadDesk(page);
  if (!phone) {
    await checkWorkInventory(before);
  }
  await selectFoundWork(page, farRide, phone);
  await checkOpenFromSearch(page);
  await selectFoundWork(page, ride, phone);
  if (!phone) {
    await checkPairFocus(page);
  }
  assert.equal(await exportBoard(page), before);
}
