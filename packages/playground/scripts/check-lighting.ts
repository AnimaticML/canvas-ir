import assert from "node:assert/strict";
import type { FrameLocator, Locator, Page } from "playwright-core";

async function samplePixels(preview: Locator) {
  return preview.evaluate((canvas: HTMLCanvasElement) => {
    const copy = Object.assign(document.createElement("canvas"), {
      width: canvas.width,
      height: canvas.height,
    });
    const context = copy.getContext("2d");
    if (!context) {
      throw new Error("Unable to read lighting preview");
    }
    context.drawImage(canvas, 0, 0);
    const pixel = (x: number, y: number): number[] =>
      Array.from(
        context.getImageData(Math.floor(x * copy.width), Math.floor(y * copy.height), 1, 1).data,
      );
    return { sphere: pixel(0.48, 0.4), floor: pixel(0.4, 0.74), tile: pixel(0.64, 0.74) };
  });
}

async function setPosition(slider: Locator, value: string): Promise<void> {
  await slider.evaluate((slider: HTMLInputElement, next) => {
    slider.value = next;
    slider.dispatchEvent(new Event("change", { bubbles: true }));
  }, value);
}

async function reopen(frame: FrameLocator, page: Page): Promise<void> {
  await setPosition(frame.getByLabel("Lamp position"), "2");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    frame.getByRole("button", { name: "Save .world" }).click(),
  ]);
  await setPosition(frame.getByLabel("Lamp position"), "-2");
  await frame.getByLabel("Open .world").setInputFiles({
    name: "lighting.world",
    mimeType: "text/plain",
    buffer: Buffer.from(await Bun.file(await download.path()).arrayBuffer()),
  });
  const slider = frame.getByLabel("Lamp position");
  await page.waitForFunction(() => {
    const iframe = document.querySelector<HTMLIFrameElement>("#lighting-embed");
    return (
      iframe?.contentDocument?.querySelector<HTMLInputElement>("#light-position")?.value === "2"
    );
  });
  assert.equal(await slider.inputValue(), "2");
}

async function frameTimings(frame: FrameLocator): Promise<void> {
  const durations = await frame
    .getByLabel("Lamp position")
    .evaluate(async (slider: HTMLInputElement) => {
      const preview = document.querySelector<HTMLCanvasElement>("#lighting-preview");
      const probe = document.createElement("canvas").getContext("2d");
      if (!preview || !probe) {
        throw new Error("Lighting timing needs a rendered preview");
      }
      const samples: number[] = [];
      for (let index = 0; index < 24; index += 1) {
        await new Promise<number>((resolve) => {
          requestAnimationFrame(resolve);
        });
        const start = performance.now();
        slider.value = String(index / 10 - 1.2);
        slider.dispatchEvent(new Event("input", { bubbles: true }));
        probe.drawImage(preview, 0, 0, 1, 1);
        probe.getImageData(0, 0, 1, 1);
        samples.push(performance.now() - start);
      }
      return samples.sort((left, right) => left - right);
    });
  const median = durations[12] ?? Number.NaN;
  const p95 = durations[22] ?? Number.NaN;
  assert(Number.isFinite(median) && Number.isFinite(p95));
  console.log(
    `Lighting preview (390 × 844, 4× CPU throttle) median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms`,
  );
}

export async function checkLighting(page: Page): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  const device = await page.context().newCDPSession(page);
  await device.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const frame = page.frameLocator("#lighting-embed");
  const preview = frame.locator('canvas[data-ready="true"]');
  await preview.waitFor();
  const lit = await samplePixels(preview);
  await frame.getByLabel("Live light").uncheck();
  const unlit = await samplePixels(preview);
  assert.notDeepEqual(lit.sphere, unlit.sphere);
  assert.notDeepEqual(lit.floor, lit.tile);
  assert.deepEqual(lit.floor, unlit.floor);
  assert.deepEqual(lit.tile, unlit.tile);
  await frame.getByLabel("Live light").check();
  await reopen(frame, page);
  const moved = await samplePixels(preview);
  assert.notDeepEqual(lit.sphere, moved.sphere);
  assert.deepEqual(lit.floor, moved.floor);
  await frameTimings(frame);
  const piece = frame.getByLabel("Piece position");
  await setPosition(piece, "1");
  assert.notDeepEqual(await samplePixels(preview), moved);
  assert.deepEqual(await frame.locator("#lighting-error").textContent(), "");
  await page.getByRole("button", { name: "Close lighting" }).click();
  assert(await page.getByRole("dialog").isHidden());
}
