import assert from "node:assert/strict";
import type { FrameLocator, Page } from "playwright-core";
import { openReinforced, reinforcedWall } from "./check-reinforced";

async function waitBoard(frame: FrameLocator, state: "intact" | "broken"): Promise<void> {
  const svg = frame.locator(`#corridor[data-wall="clay-screen"][data-state="${state}"]`);
  await svg.waitFor();
  assert.equal(
    await svg.locator('[data-object="clay-screen"]').count(),
    state === "intact" ? 1 : 0,
  );
  assert.equal(await svg.locator('[data-object^="clay-screen/"]').count(), 2);
}

async function tileZ(frame: FrameLocator): Promise<number> {
  const y = await frame.locator('[data-object="sled"]').getAttribute("y");
  assert(y !== null);
  return -Number(y) - 0.55 / 2;
}

async function checkReinforced(frame: FrameLocator): Promise<void> {
  await openReinforced(frame);
  const strong = frame.getByRole("button", { name: "Strong push" });
  await strong.click();
  await frame.getByText("Tile stopped at the wall", { exact: true }).waitFor();
  await reinforcedWall(frame).waitFor();
  assert((await tileZ(frame)) < -0.3);
}

export async function checkBreakable(page: Page): Promise<void> {
  const demo = page.frameLocator("#breakable-embed");
  const reset = demo.getByRole("button", { name: "Reset board" });
  await waitBoard(demo, "intact");
  await demo.getByRole("button", { name: "Gentle push" }).click();
  await demo.getByText("Tile stopped at the wall", { exact: true }).waitFor();
  await waitBoard(demo, "intact");
  assert((await tileZ(demo)) < -0.3);
  await reset.click();

  await demo.getByRole("button", { name: "Strong push" }).click();
  await demo.getByText("Tile reached the other side", { exact: true }).waitFor();
  await waitBoard(demo, "broken");
  assert((await tileZ(demo)) > 1.9);
  await reset.click();
  await waitBoard(demo, "intact");
  assert(Math.abs((await tileZ(demo)) + 2.4) < 0.001);

  await checkReinforced(demo);
  await page.getByRole("button", { name: "Close breakable" }).click();
  assert(await page.getByRole("dialog").isHidden());
}
