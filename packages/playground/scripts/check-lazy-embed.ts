import assert from "node:assert/strict";
import type { Page } from "playwright-core";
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
    await frame
      .locator("#board")
      .dispatchEvent("wheel", { deltaX: 1650, clientX: 400, clientY: 600 });
    await frame
      .locator(`canvas[data-embed-op^="sample:${embedPrefix}1800/"][data-contexts="1"]`)
      .waitFor();
    assert.equal(await cubes.locator("xpath=self::*[@data-contexts]").count(), 1);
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
