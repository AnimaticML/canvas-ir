import assert from "node:assert/strict";
import { RecordingContext } from "canvas-ir";
import type { Page } from "playwright-core";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";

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

export async function checkPlaygroundBoard(page: Page): Promise<void> {
  await stageLegacyBoard(page);
  const drawn = await drawWithTools(page);
  await editDrawing(page);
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
  });
  assert.equal(
    await page.getByRole("button", { name: "Open or close Graph", exact: true }).count(),
    0,
  );
  await page.getByRole("button", { name: "Open or close Morph", exact: true }).press("Enter");
  await page.getByRole("button", { name: "Play the morph" }).press("Enter");
  await page.getByRole("button", { name: "Pause the morph" }).waitFor();
}
