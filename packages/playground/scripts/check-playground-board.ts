import assert from "node:assert/strict";
import { RecordingContext } from "canvas-ir";
import type { Page } from "playwright-core";
import { addBoardSample, openBoardLayout, saveBoardLayout } from "../src/world/board-layout";

function stamp(id: string) {
  const drawing = new RecordingContext();
  drawing.beginGroup({ id });
  drawing.fillRect(0, 0, 20, 10);
  drawing.endGroup();
  return drawing.getDocument();
}

async function stageLegacyBoard(page: Page): Promise<void> {
  await page.evaluate(() => {
    localStorage.removeItem("canvasIrPlaygroundWorld");
    localStorage.setItem(
      "canvasIrLayout",
      JSON.stringify({ version: 1, content: { Badge: { x: 2400, y: -900 } }, removed: ["Star"] }),
    );
  });
  await page.reload();
  await page.waitForFunction(() => window.playgroundWorld !== undefined);
}

async function drawWithTools(page: Page): Promise<string> {
  const earlier = await page.evaluate(() => window.playgroundWorld?.list() ?? []);
  await page.getByRole("button", { name: "Rectangle: Rectangle (R)", exact: true }).press("Enter");
  const board = await page.locator("#board").boundingBox();
  assert(board);
  const x = board.x + board.width * 0.52;
  const y = board.y + board.height * 0.82;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 50, y + 28, { steps: 6 });
  await page.mouse.up();
  const ids = await page.evaluate(() => window.playgroundWorld?.list() ?? []);
  const last = ids.find((id) => !earlier.includes(id));
  assert(last, "A drawing created with the user tool is visible to the authoring API");
  return last;
}

async function editDrawing(page: Page): Promise<void> {
  const operations = await page.evaluate(
    ({ mark, discard }) => {
      const drawing = window.playgroundWorld;
      if (!drawing) {
        throw new Error("Playground authoring is unavailable");
      }
      return {
        mark: drawing.add(JSON.parse(mark)),
        discard: drawing.add(JSON.parse(discard)),
        moved: drawing.move("agent-stamp", { x: 90, y: 70 }),
        read: drawing.read("agent-stamp")?.groups?.[0]?.id,
        removed: drawing.remove("discarded-stamp"),
        listed: drawing.list().includes("agent-stamp"),
      };
    },
    {
      mark: JSON.stringify(stamp("agent-stamp")),
      discard: JSON.stringify(stamp("discarded-stamp")),
    },
  );
  assert.deepEqual(operations, {
    mark: "agent-stamp",
    discard: "discarded-stamp",
    moved: true,
    read: "agent-stamp",
    removed: true,
    listed: true,
  });
}

async function exportBoard(page: Page): Promise<string> {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "Save Playground .world" }).press("Enter"),
  ]);
  return Bun.file(await download.path()).text();
}

async function reopenBoard(page: Page, source: string): Promise<void> {
  await page.evaluate(() => {
    localStorage.clear();
  });
  await page.reload();
  await page.waitForFunction(() => window.playgroundWorld !== undefined);
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "Open Playground .world" }).press("Enter"),
  ]);
  await chooser.setFiles({
    name: "playground-board.world",
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  await page.waitForFunction(() => window.playgroundWorld?.list().includes("agent-stamp"));
}

async function verifyMorph(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Open or close Morph", exact: true }).press("Enter");
  const blend = page.getByRole("slider", { name: "Day to night" });
  assert.equal(await blend.getAttribute("aria-valuenow"), "35");
  await blend.press("ArrowRight");
  await page.waitForFunction(() => {
    const saved = window.playgroundWorld?.readComponent("icons:morph")?.blend;
    return saved !== undefined && Math.abs(saved - 0.4) < Number.EPSILON;
  });
  await page.getByRole("button", { name: "Play the morph" }).press("Enter");
  await page.getByRole("button", { name: "Pause the morph" }).waitFor();
  await page.getByRole("button", { name: "Play the morph" }).waitFor();
  const afterPlayback = openBoardLayout(await exportBoard(page));
  assert(Math.abs((afterPlayback.morphBlend ?? 0) - 0.4) < Number.EPSILON);
}

async function verifySecondMorph(page: Page): Promise<void> {
  const second = "widget:second";
  const archived = openBoardLayout(await exportBoard(page));
  const widget = archived.widgets[second];
  assert(widget);
  assert.deepEqual(widget.position, { x: -400, y: 1100 });
  assert.equal(widget.blend, 0.7);
  await page
    .getByRole("button", { name: "Open or close Morph widget:second", exact: true })
    .press("Enter");
  const slider = page.locator('[data-node="widget:second/preview/slider"]');
  assert.equal(await slider.getAttribute("aria-valuenow"), "70");
  await slider.press("ArrowLeft");
  const authored = openBoardLayout(await exportBoard(page));
  assert(Math.abs((authored.widgets[second]?.blend ?? 0) - 0.65) < Number.EPSILON);
  assert(Math.abs((authored.morphBlend ?? 0) - 0.4) < Number.EPSILON);

  assert(await page.evaluate((id) => window.playgroundWorld?.removeWidget(id), second));
  await reopenBoard(page, await exportBoard(page));
  assert.equal(
    await page.evaluate((id) => window.playgroundWorld?.readComponent(id), second),
    undefined,
  );
  assert.equal(
    await page.getByRole("button", { name: "Open or close Morph widget:second" }).count(),
    0,
  );
  assert.equal(
    await page.getByRole("button", { name: "Open or close Morph", exact: true }).count(),
    1,
  );
}

async function verifyAddMorphControl(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add Morph", exact: true }).press("Enter");
  const added = Object.values(openBoardLayout(await exportBoard(page)).widgets);
  assert.equal(added.length, 1);
  assert.equal(added[0]?.component, "morph");
}

async function authorMorphs(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.playgroundWorld?.setMorphBlend(0.35);
    window.playgroundWorld?.addMorphWidget({
      id: "widget:second",
      position: { x: -400, y: 1100 },
      blend: 0.7,
    });
  });
}

async function verifySamples(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add Badge", exact: true }).press("Enter");
  await page.waitForFunction(() => window.playgroundWorld?.listSamples().length === 1);
  const id = "sample:star-copy";
  const authored = await page.evaluate(async (id) => {
    const board = window.playgroundWorld;
    if (!board) {
      throw new Error("Playground authoring is unavailable");
    }
    await board.addSample({ id, component: "Star", position: { x: 650, y: 720 } });
    return board.moveSample(id, { x: 670, y: 750 });
  }, id);
  assert(authored);
  await reopenBoard(page, await exportBoard(page));
  const reloaded = openBoardLayout(await exportBoard(page));
  assert.equal(Object.values(reloaded.samples).length, 2);
  assert.equal(reloaded.content.Badge?.x, 2400);
  assert.equal(reloaded.samples[id]?.component, "Star");
  assert(Math.abs(reloaded.samples[id].position.x - 670) < 0.001);
  assert(Math.abs(reloaded.samples[id].position.y - 750) < 0.001);
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), id));
  await reopenBoard(page, await exportBoard(page));
  assert.equal(
    await page.evaluate((id) => window.playgroundWorld?.readComponent(id), id),
    undefined,
  );
  assert.equal(await page.evaluate(() => window.playgroundWorld?.listSamples().length), 1);
}

async function verifyChartTooltip(page: Page, id: string): Promise<void> {
  await page.evaluate(() => {
    const overlay = document.querySelector<HTMLCanvasElement>("#overlay");
    const context = overlay?.getContext("2d");
    if (!overlay || !context) {
      throw new Error("The Playground overlay is unavailable");
    }
    const fillText = context.fillText.bind(context);
    context.fillText = (...args) => {
      overlay.dataset.lastText = args[0];
      fillText(...args);
    };
  });
  const point = page.locator(`[data-node^="${id}/"][aria-label="Jan: 42 visits"]`);
  const box = await point.boundingBox();
  assert(box, `The reopened chart ${id} exposes the January point`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(
    () => document.querySelector<HTMLCanvasElement>("#overlay")?.dataset.lastText === "visits: 42",
  );
}

async function verifyHeadlessBadge(page: Page): Promise<void> {
  const layout = openBoardLayout(await exportBoard(page));
  const position = { x: 1350, y: 700 };
  const id = addBoardSample(layout, { id: "sample:headless-badge", component: "Badge", position });
  await reopenBoard(page, saveBoardLayout(layout));
  const box = await page.locator(`[data-node="${id}"]`).boundingBox();
  assert(box, "The headlessly authored Badge is on the board");
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 45, y + 25, { steps: 6 });
  await page.mouse.up();
  const moved = openBoardLayout(await exportBoard(page)).samples[id];
  assert.equal(moved?.id, id);
  assert.equal(moved.component, "Badge");
  assert(moved.position.x > position.x && moved.position.y > position.y);
}

async function verifyCharts(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Add D3 chart", exact: true }).press("Enter");
  await page.waitForFunction(() => window.playgroundWorld?.listSamples().length === 2);
  const id = "sample:visits-east";
  const position = { x: 900, y: 1040 };
  assert.equal(
    await page.evaluate((sample) => window.playgroundWorld?.addSample(sample), {
      id,
      component: "D3 chart",
      position,
    }),
    id,
  );
  const source = await exportBoard(page);
  const charts = Object.values(openBoardLayout(source).samples).filter(
    ({ component }) => component === "D3 chart",
  );
  assert.equal(charts.length, 2);
  await reopenBoard(page, source);
  assert.deepEqual(await page.evaluate((id) => window.playgroundWorld?.readComponent(id), id), {
    id,
    kind: "sample",
    component: "D3 chart",
    position,
  });
  await verifyChartTooltip(page, id);
  assert(await page.evaluate((id) => window.playgroundWorld?.removeSample(id), id));
  await reopenBoard(page, await exportBoard(page));
  const other = charts.find((chart) => chart.id !== id);
  assert(other);
  const surviving = openBoardLayout(await exportBoard(page)).samples;
  assert.equal(surviving[id], undefined);
  assert.deepEqual(surviving[other.id], other);
  await verifyChartTooltip(page, other.id);
}

export async function checkPlaygroundBoard(page: Page): Promise<void> {
  await stageLegacyBoard(page);
  const drawn = await drawWithTools(page);
  await editDrawing(page);
  await authorMorphs(page);
  await page.reload();
  await page.waitForFunction(() => window.playgroundWorld?.list().includes("agent-stamp"));
  const source = await exportBoard(page);
  const layout = openBoardLayout(source);
  const drawing = layout.drawings?.find((doc) => doc.groups?.[0]?.id === "agent-stamp");
  assert.deepEqual(layout.content.Badge, { x: 2400, y: -900 });
  assert.deepEqual(layout.removed, ["Star"]);
  assert.equal(drawing?.ops[0]?.transform.e, 90);
  assert.equal(drawing.ops[0].transform.f, 70);
  assert(!layout.drawings?.some((doc) => doc.groups?.[0]?.id === "discarded-stamp"));
  assert(layout.drawings?.some((doc) => doc.groups?.[0]?.id === drawn));

  delete layout.icons.graph;
  delete layout.content.Controls;
  await reopenBoard(page, saveBoardLayout(layout));
  assert.deepEqual(openBoardLayout(await exportBoard(page)), layout);
  const component = await page.evaluate(() => window.playgroundWorld?.readComponent("icons:morph"));
  assert.deepEqual(component, {
    id: "icons:morph",
    kind: "icons",
    component: "morph",
    position: layout.icons.morph,
    blend: 0.35,
  });
  assert.equal(
    await page.getByRole("button", { name: "Open or close Graph", exact: true }).count(),
    0,
  );
  await verifyMorph(page);
  await verifySecondMorph(page);
  await verifyAddMorphControl(page);
  await verifySamples(page);
  await verifyCharts(page);
  await verifyHeadlessBadge(page);
}
