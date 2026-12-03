import assert from "node:assert/strict";
import type { Page } from "playwright-core";

const left = "sample:pan-left";

const right = "sample:pan-right";

async function instrumentFrames(page: Page): Promise<void> {
  await page.evaluate(() => {
    const proto = WebGLRenderingContext.prototype;
    const draw = Object.getOwnPropertyDescriptor(proto, "drawArrays")
      ?.value as typeof proto.drawArrays;
    proto.drawArrays = function (...args: Parameters<typeof draw>) {
      const canvas = this.canvas;
      if (canvas instanceof HTMLCanvasElement && canvas.dataset.embedOp) {
        canvas.dataset.draws = String(Number(canvas.dataset.draws ?? 0) + 1);
      }
      draw.apply(this, args);
    };
  });
}

function cube(page: Page, id: string) {
  return page.locator(`canvas[data-embed-op^="${id}/"]`);
}

async function drawCount(page: Page, id: string): Promise<number> {
  return Number(await cube(page, id).getAttribute("data-draws"));
}

async function waitForFrames(page: Page, id: string, count: number): Promise<void> {
  await page.waitForFunction(
    ({ id, count }) => {
      const canvas = document.querySelector<HTMLCanvasElement>(`canvas[data-embed-op^="${id}/"]`);
      return Number(canvas?.dataset.draws) >= count;
    },
    { id, count },
  );
}

async function pan(page: Page, deltaX: number): Promise<void> {
  await page.locator("#board").dispatchEvent("wheel", { deltaX, clientX: 640, clientY: 640 });
}

async function addBoth(page: Page): Promise<void> {
  const samples = [
    { id: left, component: "HTML and 3D", position: { x: -350, y: 1450 } },
    { id: right, component: "HTML and 3D", position: { x: 1900, y: 1450 } },
  ];
  await page.evaluate(async (samples) => {
    for (const sample of samples) {
      await window.playgroundWorld?.addSample(sample);
    }
  }, samples);
  await page.getByRole("button", { name: "Fit the board", exact: true }).press("Enter");
}

async function provePanPausesCube(page: Page): Promise<void> {
  const box = await cube(page, left).boundingBox();
  assert(box);
  const shift = Math.ceil(box.x + box.width + 40);
  await pan(page, shift);
  await page.waitForFunction(
    (id) =>
      (document.querySelector(`canvas[data-embed-op^="${id}/"]`)?.getBoundingClientRect().right ??
        1) < 0,
    left,
  );
  await waitForFrames(page, right, (await drawCount(page, right)) + 4);
  const pausedAt = await drawCount(page, left);
  await waitForFrames(page, right, (await drawCount(page, right)) + 6);
  assert.equal(await drawCount(page, left), pausedAt);
  await pan(page, -shift);
  await waitForFrames(page, left, pausedAt + 3);
}

export async function checkEmbedVisibility(page: Page): Promise<void> {
  await instrumentFrames(page);
  await addBoth(page);
  await waitForFrames(page, left, 3);
  await waitForFrames(page, right, 3);
  const form = page.locator(`form[data-embed-op^="${left}/"]`);
  const name = form.getByRole("textbox", { name: "Name" });
  await name.fill("Riley");
  await provePanPausesCube(page);
  assert.equal(await name.inputValue(), "Riley");
  await name.press("Enter");
  await form.getByText("Hello, Riley", { exact: true }).waitFor();
  const secondForm = page.locator(`form[data-embed-op^="${right}/"]`);
  const secondName = secondForm.getByRole("textbox", { name: "Name" });
  assert.equal(await secondName.inputValue(), "");
  await secondName.fill("Alex");
  await secondName.press("Enter");
  await secondForm.getByText("Hello, Alex", { exact: true }).waitFor();
  const ids = await page.evaluate(() => window.playgroundWorld?.listSamples());
  assert(ids?.includes(left) && ids.includes(right));
}
