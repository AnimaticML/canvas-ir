import assert from "node:assert/strict";
import { basename } from "node:path";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import { chromium } from "playwright-core";
import type { Page } from "playwright-core";

const fixture = `
<world id="atrium" version="1" space="3d" default-camera="entry-lens">
  <view id="arrival" />
  <view id="return" camera="side-lens" />
  <camera id="entry-lens" target="visitor" position.x="0" position.y="1.4" position.z="4" />
  <camera id="side-lens" target="visitor" position.x="2" position.y="1.4" position.z="3" />
  <entity id="bench" kind="table" position.x="0" position.y="0">
    <entity id="visitor" kind="person" position.x="0" position.y="1.2" />
  </entity>
  <entity id="music" kind="soundtrack" resource="audio" position.x="4" position.y="0" parameters.note="intro" />
  <resource id="audio" uri="assets/intro.ogg" />
</world>`;

async function upload(page: Page, name: string, source: string): Promise<void> {
  await page.getByLabel("Local world file").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
}

async function openFixture(page: Page): Promise<void> {
  await upload(page, "atrium-source.world", fixture);
  await page.getByText("atrium · 3D · atrium-source.world").waitFor();
  assert.match(await page.locator("#notice").innerText(), /music \(soundtrack\)/);
  const preview = page.locator("#scene svg");
  await preview.locator("path").first().waitFor();
  const center = await preview.boundingBox();
  assert(center);
  await preview.click({ position: { x: center.width / 2, y: center.height / 2 } });
  assert.equal(await page.getByLabel("Entity").inputValue(), "visitor");
  assert.equal(await page.locator("#origin").innerText(), "Relative to bench");
}

async function editFixture(page: Page): Promise<void> {
  const x = page.getByRole("spinbutton", { name: "X", exact: true });
  const move = page.getByRole("button", { name: "Apply position" });
  await x.fill("0.5");
  await move.click();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await x.inputValue(), "0");
  await x.fill("0.5");
  await move.click();
  const view = page.getByLabel("Virtual view");
  const camera = page.getByLabel("Camera", { exact: true });
  await view.selectOption("return");
  await camera.selectOption("entry-lens");
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  assert.equal(await camera.inputValue(), "side-lens");
  await camera.selectOption("entry-lens");
  await view.selectOption("arrival");
  assert.equal(await camera.inputValue(), "");
  assert.equal(await camera.locator("option:checked").textContent(), "World default (entry-lens)");
  await view.selectOption("return");
  assert.equal(await camera.inputValue(), "entry-lens");
}

async function checkInvalidFile(page: Page): Promise<void> {
  await upload(page, "bad.world", fixture.replace('target="visitor"', 'target="missing"'));
  await page.getByText(/entry-lens.target: Expected an? entity with id "missing"/).waitFor();
  assert.equal(await page.getByLabel("Virtual view").inputValue(), "return");
  assert.equal(await page.getByLabel("Camera", { exact: true }).inputValue(), "entry-lens");
  assert.equal(await page.getByRole("spinbutton", { name: "X", exact: true }).inputValue(), "0.5");
}

async function downloadSource(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save .world" }).click(),
  ]);
  assert.equal(download.suggestedFilename(), "atrium.world");
  return Bun.file(await download.path()).text();
}

function checkSavedSource(source: string): void {
  const opened = openWorldSource(source);
  assert(opened.ok);
  const projected = projectWorld(opened.value);
  assert(projected.ok);
  const world = projected.value;
  assert.equal(world.id, "atrium");
  assert.deepEqual([...world.entities.keys()].sort(), ["bench", "music", "visitor"]);
  assert.deepEqual([...world.cameras.keys()].sort(), ["entry-lens", "side-lens"]);
  assert.deepEqual([...world.views.keys()].sort(), ["arrival", "return"]);
  assert.deepEqual(world.entities.get("visitor")?.position, { x: 0.5, y: 1.2 });
  assert.equal(world.entities.get("visitor")?.parentId, "bench");
  assert.equal(world.views.get("arrival")?.cameraId, "entry-lens");
  assert.equal(world.views.get("arrival")?.cameraOverrideId, undefined);
  assert.equal(world.views.get("return")?.cameraOverrideId, "entry-lens");
  assert.equal(world.entities.get("music")?.kind, "soundtrack");
  assert.deepEqual(world.entities.get("music")?.parameters, { note: "intro" });
  assert.equal(world.resources.get("audio"), "assets/intro.ogg");
}

async function reopenExport(page: Page): Promise<void> {
  const source = await downloadSource(page);
  checkSavedSource(source);
  await upload(page, "atrium.world", source);
  await page.getByText("atrium · 3D · atrium.world").waitFor();
  await page.getByLabel("Entity").selectOption("visitor");
  assert.equal(await page.getByRole("spinbutton", { name: "X", exact: true }).inputValue(), "0.5");
  await page.getByLabel("Virtual view").selectOption("return");
  assert.equal(await page.getByLabel("Camera", { exact: true }).inputValue(), "entry-lens");
  assert(await page.getByRole("button", { name: "Undo", exact: true }).isDisabled());
}

async function openFlatWorld(page: Page): Promise<void> {
  const flat = `<world id="floorplan" version="1" space="2d">
    <entity id="seat" kind="person" position.x="0" position.y="0" />
  </world>`;
  await upload(page, "floorplan.world", flat);
  await page.getByText("floorplan · 2D · floorplan.world").waitFor();
  await page.getByLabel("Entity").selectOption("seat");
  assert(await page.getByLabel("Camera", { exact: true }).isDisabled());
  assert(await page.getByRole("spinbutton", { name: "Z", exact: true }).isHidden());
  await page.locator("#scene svg path").first().waitFor();
}

export async function checkWorldEditor(page: Page): Promise<void> {
  await page.getByText("interview · 3D · Interview template").waitFor();
  await openFixture(page);
  await editFixture(page);
  await checkInvalidFile(page);
  await reopenExport(page);
  await openFlatWorld(page);
}

async function runLocalCheck(url: URL): Promise<void> {
  const executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(10000);
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await page.goto(url.href);
    await checkWorldEditor(page);
    assert.deepEqual(errors, []);
    console.log(
      "World editor: open, pick, move, undo, change camera, save, reopen, and reject invalid input",
    );
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  const bundle = await Bun.build({
    entrypoints: [new URL("../src/world.html", import.meta.url).pathname],
  });
  if (!bundle.success) {
    throw new AggregateError(bundle.logs, "World editor build failed");
  }
  const assets = new Map(bundle.outputs.map((file) => [`/${basename(file.path)}`, file]));
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const asset = assets.get(new URL(request.url).pathname);
      return asset ? new Response(asset) : new Response(null, { status: 404 });
    },
  });
  try {
    await runLocalCheck(new URL("world.html", server.url));
  } finally {
    await server.stop(true);
  }
}
