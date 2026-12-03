import assert from "node:assert/strict";
import type { Page } from "playwright-core";

export async function checkTabletopRules(page: Page): Promise<void> {
  const game = page.frameLocator("#rules-embed");
  const confirm = game.getByRole("button", { name: "Confirm turn" });
  await game.getByText("Choose a move", { exact: true }).waitFor();
  assert(await confirm.isDisabled());
  await game.getByRole("button", { name: "Approach" }).click();
  await game.getByText("Confirm approach?", { exact: true }).waitFor();
  assert.equal(await game.locator("#counter").textContent(), "2 turns left");
  await confirm.click();
  await game.getByText("1 turn left", { exact: true }).waitFor();
  await game.locator('#corridor[data-state="intact"]').waitFor();
  await game.getByRole("button", { name: "Cross" }).click();
  await confirm.click();
  await game.getByText("Tile delivered", { exact: true }).waitFor();
  await game.locator('#corridor[data-state="broken"]').waitFor();
}

export async function checkArcadeRules(page: Page): Promise<void> {
  const game = page.frameLocator("#rules-embed");
  await game.getByText("Ready", { exact: true }).waitFor();
  await game.getByRole("button", { name: "Start", exact: true }).click();
  await page.keyboard.down("Space");
  try {
    await game.getByText("Tile delivered", { exact: true }).waitFor();
  } finally {
    await page.keyboard.up("Space");
  }
  await game.locator('#corridor[data-state="broken"]').waitFor();
  await game.getByRole("button", { name: "Reset challenge" }).click();
  await game.getByRole("button", { name: "Start", exact: true }).click();
  await game.getByText("Time expired", { exact: true }).waitFor();
  await game.locator('#corridor[data-state="intact"]').waitFor();
}
