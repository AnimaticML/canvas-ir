import assert from "node:assert/strict";
import type { FrameLocator, Page } from "playwright-core";
import { addBoardSample, emptyLayout, saveBoardLayout } from "../src/world/board-layout";

const embedPrefix = "lazy-embed-";

function offscreenBoard(): string {
  const layout = emptyLayout();
  layout.inventory = true;
  layout.drawings = [];
  for (const x of [1800, 3600, 5400]) {
    addBoardSample(layout, {
      id: `sample:${embedPrefix}${String(x)}`,
      component: "HTML and 3D",
      position: { x, y: 200 },
    });
  }
  return saveBoardLayout(layout);
}

async function observeContexts(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const proto = HTMLCanvasElement.prototype;
    const getContext = Object.getOwnPropertyDescriptor(proto, "getContext")
      ?.value as typeof proto.getContext;
    proto.getContext = new Proxy(getContext, {
      apply(target, canvas: HTMLCanvasElement, args: [string, unknown?]) {
        if (args[0] === "webgl" && canvas.dataset.embedOp?.startsWith("sample:lazy-embed-")) {
          canvas.dataset.contexts = String(Number(canvas.dataset.contexts ?? 0) + 1);
          if (
            canvas.dataset.embedOp.startsWith("sample:lazy-embed-3600/") &&
            canvas.dataset.contexts === "1"
          ) {
            return null;
          }
        }
        return Reflect.apply<HTMLCanvasElement, [string, unknown?], RenderingContext | null>(
          target,
          canvas,
          args,
        );
      },
    });
  });
}

async function reopenOffscreenBoard(page: Page): Promise<string | null> {
  return page.evaluate((source) => {
    const previous = localStorage.getItem("canvasIrPlaygroundWorld");
    localStorage.setItem("canvasIrPlaygroundWorld", source);
    sessionStorage.setItem("canvasIrView", JSON.stringify({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }));
    const frame = document.createElement("iframe");
    frame.id = "lazy-embed-review";
    frame.style.cssText = "position:fixed;inset:0;width:950px;height:680px;z-index:10";
    frame.src = "./";
    document.body.append(frame);
    return previous;
  }, offscreenBoard());
}

async function pan(frame: FrameLocator, deltaX: number): Promise<void> {
  await frame.locator("#board").dispatchEvent("wheel", { deltaX, clientX: 400, clientY: 600 });
}

async function verifyRetry(frame: FrameLocator): Promise<void> {
  const second = frame.locator(`canvas[data-embed-op^="sample:${embedPrefix}3600/"]`);
  const status = second.locator("..").getByRole("status");
  await pan(frame, 1800);
  await status.filter({ hasText: "WebGL unavailable" }).waitFor();
  assert.equal(await second.getAttribute("data-contexts"), "1");

  await pan(frame, -1800);
  await second.evaluate(async () => {
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
  });
  await pan(frame, 1800);
  await status.waitFor({ state: "hidden" });
  assert.equal(await second.getAttribute("data-contexts"), "2");
}

export async function checkLazyEmbed(page: Page): Promise<void> {
  await observeContexts(page);
  const previous = await reopenOffscreenBoard(page);
  try {
    const frame = page.frameLocator("#lazy-embed-review");
    const cubes = frame.locator(`canvas[data-embed-op^="sample:${embedPrefix}"]`);
    await cubes.last().waitFor();
    assert.equal(await cubes.count(), 3);
    assert.equal(await frame.getByRole("textbox", { name: "Name" }).count(), 3);
    assert.equal(await cubes.locator("xpath=self::*[@data-contexts]").count(), 0);
    await pan(frame, 1650);
    await frame
      .locator(`canvas[data-embed-op^="sample:${embedPrefix}1800/"][data-contexts="1"]`)
      .waitFor();
    assert.equal(await cubes.locator("xpath=self::*[@data-contexts]").count(), 1);
    await verifyRetry(frame);
  } finally {
    await page.evaluate((saved) => {
      document.querySelector("#lazy-embed-review")?.remove();
      if (saved === null) {
        localStorage.removeItem("canvasIrPlaygroundWorld");
      } else {
        localStorage.setItem("canvasIrPlaygroundWorld", saved);
      }
    }, previous);
  }
}
