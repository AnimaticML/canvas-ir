import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import type { Browser, Page } from "playwright-core";
import { checkTabletopRules, checkArcadeRules } from "./check-rules";
import { checkBreakable } from "./check-breakable";
import { checkLighting } from "./check-lighting";
import { checkWorldEditor } from "./check-world";
import { checkPlaygroundBoard } from "./check-playground-board";
import { checkPlaygroundTheme } from "./check-playground-theme";
import { checkSpatialDesk } from "./check-spatial-desk";
import { checkImportedTabletop, checkTabletop } from "./check-tabletop";

async function reportHas(page: Page, value: string): Promise<void> {
  await page.waitForFunction(
    (expected) => document.querySelector("#review-result")?.textContent?.includes(expected),
    value,
  );
}

async function checkDepth(page: Page): Promise<void> {
  await reportHas(page, '"seconds": 0.6');
  const sizes = page.locator("figcaption");
  assert.match(await sizes.first().innerText(), /camera-a · guest · 32\.9/);
  const other = await page.locator("figure svg").last().innerHTML();
  await page.getByRole("button", { name: "Move camera A closer" }).click();
  await page.getByText(/camera-a · guest · 44\.0/).waitFor();
  assert.equal(await page.locator("figure svg").last().innerHTML(), other);
  await page.getByRole("button", { name: "Undo camera move" }).click();
  await page.getByText(/camera-a · guest · 32\.9/).waitFor();
}

async function checkDocument(page: Page): Promise<void> {
  await reportHas(page, '"reverse-shot": "camera-b"');
  const first = page.locator("figure img").first();
  const original = await first.getAttribute("src");
  await page.getByRole("button", { name: "Move table" }).click();
  await reportHas(page, '"x": 0.3');
  assert.notEqual(await first.getAttribute("src"), original);
  await page.getByRole("button", { name: "Use camera A for reverse shot" }).click();
  await reportHas(page, '"reverse-shot": "camera-a"');
  await page.getByRole("button", { name: "Undo edit" }).click();
  await reportHas(page, '"reverse-shot": "camera-b"');
  await page.getByRole("button", { name: "Save and reopen" }).click();
  await reportHas(page, "Saved JSON reopened with identical authored data");
  await reportHas(page, '"x": 0.3');
}

async function checkCinema(page: Page): Promise<void> {
  await reportHas(page, '"steps": 15');
  await page.getByRole("button", { name: "Pause screen" }).click();
  await reportHas(page, '"screenPaused": true');
  const advance = page.getByRole("button", { name: "Advance world 0.1 s" });
  await advance.click();
  await reportHas(page, '"steps": 21');
  await reportHas(page, '"seconds": 0.25');
  const first = page.locator("figure img").first();
  const initial = await first.getAttribute("src");
  await page.getByRole("button", { name: "Seek screen" }).click();
  await reportHas(page, '"seconds": 2.1875');
  await reportHas(page, '"index": 52');
  assert.notEqual(await first.getAttribute("src"), initial);
  await advance.click();
  await reportHas(page, '"steps": 27');
  await reportHas(page, '"seconds": 2.1875');
  await page.getByRole("button", { name: "Repeat cut" }).click();
  await reportHas(page, '"eventsBefore": 1');
  await reportHas(page, '"eventsAfter": 1');
}

async function checkObservation(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Inspect both views" }).click();
  await reportHas(page, '"instanceId": "programmatic-demo"');
  await reportHas(page, '"stateToken"');
  assert.equal(await page.locator("figure img").count(), 2);
  const reported = await page.locator("#review-result").innerText();
  const objectIds = [...reported.matchAll(/"objectId": "([^"]+)"/g)].map((match) => match[1]);
  assert.equal(objectIds.length, 2);
  assert.equal(objectIds[0], objectIds[1]);
}

async function checkPlay(page: Page): Promise<void> {
  await reportHas(page, '"tick": 0');
  await page.getByRole("button", { name: "Try the obstacle as destination" }).click();
  await page.getByRole("button", { name: "Move to destination" }).click();
  await page.getByRole("button", { name: "Step one tick" }).click();
  await reportHas(page, '"reason": "not-a-destination"');
  await page.getByRole("button", { name: "Run 120 ticks" }).click();
  await reportHas(page, '"status": "accepted"');
  await reportHas(page, '"tick": 80,\n      "status": "completed"');
  await reportHas(page, '"tick": 121');
  const output = await page.locator("#review-result").innerText();
  assert.match(
    output,
    /"id": "token",\s*"kind": "movable",\s*"position": \{\s*"x": (?:2\b|1\.999)/,
  );
  await page.getByRole("button", { name: "Switch view" }).click();
  await page.getByText("close", { exact: true }).waitFor();
  assert.equal(await page.locator("#review-result").innerText(), output);
  await checkAuthoredBoard(page);
}

const customBoard = `
<world id="custom-board" version="1" space="3d">
  <entity id="sled" kind="movable" position.x="-2" position.y="0" position.z="0" />
  <entity id="dock" kind="destination" position.x="2" position.y="0" position.z="0" />
  <entity id="wall" kind="obstacle" position.x="0" position.y="0" position.z="0.95" />
</world>`;

async function stageBoard(page: Page): Promise<Buffer> {
  await page.getByLabel("Local world file").setInputFiles({
    name: "custom.world",
    mimeType: "text/plain",
    buffer: Buffer.from(customBoard),
  });
  await page.getByText("custom-board · 3D · custom.world").waitFor();
  await page.getByLabel("Entity", { exact: true }).selectOption("wall");
  assert(await page.locator("#notice").isHidden());
  await page.getByRole("spinbutton", { name: "Z", exact: true }).fill("0");
  await page.getByRole("button", { name: "Apply position" }).click();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save .world" }).click(),
  ]);
  return Buffer.from(await Bun.file(await download.path()).arrayBuffer());
}

async function readPlayResults(page: Page) {
  const value = await page.locator("#review-result").innerText();
  return JSON.parse(value) as { outcomes: unknown[]; terminalEvents: unknown[] };
}

async function checkAuthoredBoard(page: Page): Promise<void> {
  const play = page.url();
  await page.goto(new URL("../world/", play).href);
  const edited = await stageBoard(page);
  await page.goto(play);
  await reportHas(page, '"tick": 0');
  await page.getByLabel("Open play board").setInputFiles({
    name: "custom-board.world",
    mimeType: "text/plain",
    buffer: edited,
  });
  await reportHas(page, '"id": "sled"');
  assert.equal(await page.getByLabel("Object", { exact: true }).inputValue(), "sled");
  assert.equal(await page.getByLabel("Destination", { exact: true }).inputValue(), "dock");
  await page.getByRole("button", { name: "Move to destination" }).click();
  await page.getByRole("button", { name: "Run 120 ticks" }).click();
  await reportHas(page, '"status": "accepted"');
  await reportHas(page, '"tick": 56,\n      "status": "stopped",\n      "reason": "no-progress"');
  const desktop = await readPlayResults(page);
  assert.deepEqual(desktop.outcomes, [
    {
      command: {
        tick: 1,
        intent: { kind: "move-to", objectId: "sled", destinationId: "dock", actionId: "move-1" },
      },
      decision: { status: "accepted" },
    },
  ]);
  await checkImportedTabletop(page, edited);
  const tabletop = await readPlayResults(page);
  assert.deepEqual(tabletop.outcomes, desktop.outcomes);
  assert.deepEqual(tabletop.terminalEvents, desktop.terminalEvents);
}

async function checkFaceRig(page: Page): Promise<void> {
  await page.getByText("neutral", { exact: true }).waitFor();
  const canvas = page.getByLabel("Mannequin face preview");
  const neutral = await canvas.screenshot();
  await page.getByRole("button", { name: "Open jaw" }).click();
  assert.match(await page.locator("#jawOpen").innerText(), /Found · weight 1\.00/);
  assert.match(await page.locator("#jaw").innerText(), /Found · [1-9]\d*\.\d°/);
  assert.notDeepEqual(await canvas.screenshot(), neutral);
  await page.getByRole("button", { name: "Blink left" }).click();
  assert.match(await page.locator("#eyeBlinkLeft").innerText(), /Found · weight 1\.00/);
  assert.match(await page.locator("#eyeBlinkRight").innerText(), /Found · weight 0\.00/);
  await page.getByRole("button", { name: "Blink right" }).click();
  assert.match(await page.locator("#eyeBlinkLeft").innerText(), /Found · weight 0\.00/);
  assert.match(await page.locator("#eyeBlinkRight").innerText(), /Found · weight 1\.00/);
  await page.getByRole("button", { name: "Neutral" }).click();
  assert.match(await page.locator("#jaw").innerText(), /Found · 0\.0°/);
}

const routes = [
  { title: "World actions", path: "world-demos/play.html", exercise: checkPlay },
  { title: "3D interview", path: "world-demos/interview-3d.html", exercise: checkDepth },
  { title: "World document", path: "world-demos/document.html", exercise: checkDocument },
  { title: "Cinema", path: "world-demos/cinema.html", exercise: checkCinema },
  { title: "Observation", path: "world-demos/observation.html", exercise: checkObservation },
  { title: "World editor", path: "world/", exercise: checkWorldEditor },
];

async function checkIndex(page: Page): Promise<void> {
  for (const { title, path } of routes) {
    const href = await page.getByRole("link", { name: title, exact: true }).getAttribute("href");
    assert(href);
    assert.equal(new URL(href, page.url()).pathname, new URL(`../${path}`, page.url()).pathname);
  }
}

type DemoCheck = (page: Page) => Promise<void>;

async function checkPage(browser: Browser, url: URL, exercise: DemoCheck): Promise<void> {
  const page = await browser.newPage();
  page.setDefaultTimeout(12000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("response", (response) => {
    if (response.status() >= 400) {
      errors.push(`${String(response.status())} ${response.url()}`);
    }
  });
  try {
    const response = await page.goto(url.href);
    assert(response?.ok());
    assert.equal(page.url(), url.href);
    await exercise(page);
    assert.deepEqual(errors, []);
    console.log(`Verified ${url.href}`);
  } catch (error) {
    const alerts = await page.getByRole("alert").allTextContents();
    throw new Error(`Review failed for ${url.href}: ${[...errors, ...alerts].join(" | ")}`, {
      cause: error,
    });
  } finally {
    await page.close();
  }
}

function serveBuild() {
  const files = [
    "index.html",
    "game.html",
    "lighting.html",
    "breakable.html",
    "rules.html",
    "lighting-floor.png",
    "ar-vendor/opencv.js",
    "face-check.html",
    "mannequin.glb",
    "HavokPhysics.wasm",
    "world-demos/index.html",
    "world-demos/review.css",
    "world-demos/review.js",
    "world-demos/play.js",
    ...routes.map(({ path }) => (path.endsWith("/") ? `${path}index.html` : path)),
  ];
  const assets = new Map(
    files.map((file) => [
      `/canvas-ir/${file.replace(/index\.html$/, "")}`,
      Bun.file(new URL(`../dist/${file}`, import.meta.url)),
    ]),
  );
  return Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const asset = assets.get(new URL(request.url).pathname);
      return asset ? new Response(asset) : new Response(null, { status: 404 });
    },
  });
}

const publicBase = Bun.argv[2];

const server = publicBase ? undefined : serveBuild();

const base = publicBase ? new URL(publicBase) : new URL("canvas-ir/", server?.url);

async function checkSite(baseUrl: URL): Promise<void> {
  const executablePath = process.env.CHROMIUM_PATH;
  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  try {
    await checkPage(browser, baseUrl, checkPlaygroundBoard);
    await checkPage(browser, new URL("?desk", baseUrl), checkPlaygroundTheme);
    await checkSpatialDesk(browser, new URL("?desk", baseUrl));
    await checkPage(browser, new URL("?lighting", baseUrl), checkLighting);
    await checkPage(browser, new URL("?breakable", baseUrl), checkBreakable);
    await checkPage(browser, new URL("?rules=tabletop", baseUrl), checkTabletopRules);
    await checkPage(browser, new URL("?rules=arcade", baseUrl), checkArcadeRules);
    await checkPage(browser, new URL("world-demos/", baseUrl), checkIndex);
    await checkPage(browser, new URL("face-check.html", baseUrl), checkFaceRig);
    await checkPage(browser, new URL("world-demos/play.html?tabletop", baseUrl), checkTabletop);
    for (const { path, exercise } of routes) {
      await checkPage(browser, new URL(path, baseUrl), exercise);
    }
  } finally {
    await browser.close();
  }
}

try {
  await checkSite(base);
} finally {
  await server?.stop(true);
}
