import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright-core";
import { openBoardLayout } from "../src/world/board-layout";

const foreign = '<world id="another-world" version="1" space="3d" />';

function inspect(...args: string[]) {
  return Bun.spawnSync([process.execPath, join(import.meta.dir, "inspect-world.ts"), ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
}

export async function checkWorldInventory(page: Page, source: string): Promise<void> {
  const expected = await page.evaluate(() => {
    const board = window.playgroundWorld;
    if (!board) {
      throw new Error("The Playground board is unavailable");
    }
    return board.listSamples().map((id) => board.readComponent(id));
  });
  const folder = await mkdtemp(join(tmpdir(), "canvas-ir-inventory-"));
  try {
    const boardPath = join(folder, "playground.world");
    const otherPath = join(folder, "foreign.world");
    await Promise.all([Bun.write(boardPath, source), Bun.write(otherPath, foreign)]);
    const result = inspect(boardPath);
    assert.equal(result.exitCode, 0, result.stderr.toString());
    assert.deepEqual(JSON.parse(result.stdout.toString()), expected);
    const rejected = inspect(otherPath);
    assert.notEqual(rejected.exitCode, 0);
    assert.equal(rejected.stdout.toString(), "");
    assert.equal(
      rejected.stderr.toString().trim(),
      "Expected a 2D board; another-world is a 3D World",
    );
    assert.equal(await Bun.file(boardPath).text(), source);
    assert.equal(await Bun.file(otherPath).text(), foreign);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export async function checkWorkInventory(source: string): Promise<void> {
  const folder = await mkdtemp(join(tmpdir(), "canvas-ir-work-inventory-"));
  try {
    const path = join(folder, "desk.world");
    await Bun.write(path, source);
    const result = inspect("--works", path);
    assert.equal(result.exitCode, 0, result.stderr.toString());
    const { works } = openBoardLayout(source);
    assert.deepEqual(JSON.parse(result.stdout.toString()), Object.values(works));
    assert.equal(works["work:ride"]?.target, "pelican-ride");
    assert.equal(works["work:ride-reference"]?.target, "pelican-ride");
    assert.equal(works["work:ride-reference"].position.x, 12_000);
    assert.equal(works["work:unavailable"]?.target, "missing-pelican-ride");
    assert.equal(await Bun.file(path).text(), source);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
