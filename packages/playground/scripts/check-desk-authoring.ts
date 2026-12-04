import assert from "node:assert/strict";
import type { Browser, Locator, Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

async function tabTo(page: Page, target: Locator): Promise<void> {
  await target.waitFor();
  for (let index = 0; index < 30; index += 1) {
    if (await target.evaluate((element) => document.activeElement === element)) {
      return;
    }
    await page.keyboard.press("Tab");
  }
  assert.fail("Tab did not reach the expected desk control");
}

async function checkKeyboardViewer(page: Page): Promise<void> {
  const ride = page.locator('[data-node="work:ride"][role="button"]');
  await tabTo(page, ride);
  await page.keyboard.press("Enter");
  const open = page.getByRole("button", { name: "Open", exact: true });
  await tabTo(page, open);
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Work viewer" });
  await dialog.frameLocator("iframe").locator("canvas").first().waitFor();
  assert(page.frames().some((frame) => frame.url().endsWith("/game.html")));
  await tabTo(page, dialog.getByRole("button", { name: "Return to desk" }));
  await page.keyboard.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await page.waitForFunction(() => document.activeElement?.id === "open-work");
  await page.getByText("Pelican Ride", { exact: true }).waitFor();
}

async function addLighting(page: Page): Promise<string> {
  await page.getByRole("button", { name: "Add work", exact: true }).click();
  const picker = page.getByRole("dialog", { name: "Add work" });
  await picker.getByLabel("Work", { exact: true }).selectOption("lighting");
  await picker.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByText("Lighting Study", { exact: true }).waitFor();
  const { works } = openBoardLayout(await exportBoard(page));
  const lighting = Object.values(works).find(
    ({ id, target }) => id !== "work:lighting" && target === "lighting",
  );
  assert(lighting);
  assert.equal(lighting.position.x, works["work:ride"]?.position.x);
  assert(lighting.position.y > 86 && lighting.position.y < 300);
  return lighting.id;
}

async function moveAddedWork(page: Page, id: string): Promise<void> {
  const point = await page.evaluate((card) => {
    const bounds = window.canvasIrFloor.scene().bounds(card);
    if (!bounds) {
      return null;
    }
    const view = window.canvasIrFloor.view();
    return {
      x: view.a * (bounds.x + bounds.width / 2) + view.e,
      y: view.d * (bounds.y + bounds.height / 2) + view.f,
    };
  }, id);
  assert(point);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 76, point.y + 40, { steps: 10 });
  await page.mouse.up();
}

async function checkAddedWorks(browser: Browser, url: URL, authored: string): Promise<void> {
  const page = await browser.newPage();
  try {
    await page.goto(url.href);
    await page.waitForFunction(() => window.playgroundWorld !== undefined);
    page.once("dialog", (dialog) => {
      void dialog.accept();
    });
    await chooseBoardFile(page, authored);
    await page.waitForFunction(() => {
      return document.querySelectorAll('[data-node^="work:"][role="button"]').length === 6;
    });
    const actual = openBoardLayout(await exportBoard(page));
    assert.deepEqual(actual.works, openBoardLayout(authored).works);
  } finally {
    await page.close();
  }
}

export async function checkDeskAuthoring(browser: Browser, url: URL): Promise<void> {
  const page = await browser.newPage();
  try {
    await page.goto(url.href);
    await page.waitForFunction(() => window.playgroundWorld !== undefined);
    await checkKeyboardViewer(page);
    const lighting = await addLighting(page);
    const copy = await page.evaluate(() =>
      window.playgroundWorld?.addWork("pelican-ride", { x: 450, y: 385 }),
    );
    assert(copy && copy !== "work:ride");
    const original = openBoardLayout(await exportBoard(page));
    assert.equal(original.works[copy]?.target, "pelican-ride");
    await moveAddedWork(page, lighting);
    const final = await exportBoard(page);
    const moved = openBoardLayout(final);
    assert.notDeepEqual(moved.works[lighting]?.position, original.works[lighting]?.position);
    assert.deepEqual(moved.works[copy], original.works[copy]);
    await checkAddedWorks(browser, url, final);
    console.log(`Verified keyboard selection and added work placements at ${url.href}`);
  } finally {
    await page.close();
  }
}
