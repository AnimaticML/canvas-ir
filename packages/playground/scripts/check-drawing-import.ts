import assert from "node:assert/strict";
import type { Dialog, Page } from "playwright-core";
import { RecordingContext, serializeDocument } from "canvas-ir";
import type { IRDocument } from "canvas-ir";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { morphWidget } from "../src/world/board-widgets";
import { D3_SAMPLE } from "../src/sample";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

async function worldAutosave(page: Page): Promise<string | null> {
  return page.evaluate(() =>
    localStorage.getItem(
      new URLSearchParams(location.search).has("desk")
        ? "canvasIrSpatialDesk"
        : "canvasIrPlaygroundWorld",
    ),
  );
}

export async function checkInvalidDrawingImport(page: Page): Promise<void> {
  const multiRoot: IRDocument = {
    version: 1,
    groups: [{ id: "first" }, { id: "second" }],
    ops: [],
  };
  await verifyRejectedDrawings(page, {
    drawings: [multiRoot],
    message: "A Playground drawing needs one named root group",
  });
  await verifyRejectedDrawings(page, {
    drawings: [
      { version: 1, groups: [{ id: "a" }, { id: "part", parent: "a" }], ops: [] },
      { version: 1, groups: [{ id: "a/part" }], ops: [] },
    ],
    message: "Playground drawings share scene ID a/part",
  });
  await checkSampleDescendantImport(page);
}

/**
 * The board refuses to save invalid drawings, so the file is written the way
 * version 1 boards stored them: each drawing packed into one parameter.
 */
function withPackedDrawings(source: string, drawings: readonly IRDocument[]): string {
  const entities = drawings.map((drawing) => {
    const name = drawing.groups?.find(({ parent }) => parent === undefined)?.id ?? "";
    const props = {
      position: { x: 0, y: 0 },
      parameters: { name, document: serializeDocument(drawing) },
    };
    const id = `drawing:${encodeURIComponent(name)}`;
    return `<entity id="${id}" kind="drawing"><script type="application/json">${JSON.stringify(props)}</script></entity>`;
  });
  return source.replace(/<\/world>$/, `${entities.join("")}</world>`);
}

async function verifyRejectedDrawings(
  page: Page,
  {
    drawings,
    message,
    widget,
  }: { drawings: IRDocument[]; message: string; widget?: ReturnType<typeof morphWidget> },
): Promise<void> {
  const activeSource = await exportBoard(page);
  const activeSave = await worldAutosave(page);
  assert(activeSave);
  const invalid = openBoardLayout(activeSource);
  invalid.drawings = widget ? (invalid.drawings ?? []) : [];
  if (widget) {
    invalid.widgets[widget.id] = widget;
  }
  const confirmations: string[] = [];
  const unexpected = (dialog: Dialog): void => {
    confirmations.push(dialog.message());
    void dialog.dismiss();
  };
  page.on("dialog", unexpected);
  try {
    await chooseBoardFile(page, withPackedDrawings(saveBoardLayout(invalid), drawings));
    await page.getByRole("alert").filter({ hasText: message }).waitFor();
  } finally {
    page.off("dialog", unexpected);
  }
  assert.deepEqual(confirmations, []);
  assert.equal(await exportBoard(page), activeSource);
  assert.equal(await worldAutosave(page), activeSave);
}

function sampleDrawing(id: string): IRDocument {
  const recorder = new RecordingContext();
  recorder.beginGroup({ id, meta: { source: "drawn" } });
  recorder.fillRect(0, 0, 22, 10);
  recorder.endGroup();
  return recorder.getDocument();
}

async function checkSampleDescendantImport(page: Page): Promise<void> {
  const sampleId = "sample:import-collision";
  const descendant = await page.evaluate(
    async ({ id, component }) => {
      await window.playgroundWorld?.addSample({ id, component, position: { x: 50, y: 50 } });
      return window.canvasIrFloor.scene().document.groups?.find((group) => group.parent === id)?.id;
    },
    { id: sampleId, component: D3_SAMPLE },
  );
  assert(descendant && descendant.startsWith(`${sampleId}/`));
  await verifyRejectedDrawings(page, {
    drawings: [sampleDrawing(descendant)],
    message: `Drawing and sample share ID ${descendant}`,
  });

  const neighbor = `${descendant}-note`;
  const incoming = openBoardLayout(await exportBoard(page));
  incoming.drawings = [...(incoming.drawings ?? []), sampleDrawing(neighbor)];
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await chooseBoardFile(page, saveBoardLayout(incoming));
  await page.waitForFunction((id) => window.playgroundWorld?.list().includes(id), neighbor);
  const reopened = openBoardLayout(await exportBoard(page));
  assert(reopened.samples[sampleId]);
  assert(reopened.drawings?.some(({ groups }) => groups?.[0]?.id === neighbor));
}

function agentPlan(id: string): IRDocument {
  const recorder = new RecordingContext();
  recorder.beginGroup({ id });
  recorder.fillRect(75, 260, 22, 10);
  recorder.endGroup();
  return recorder.getDocument();
}

export async function checkDeskDrawingImports(page: Page): Promise<void> {
  const widget = morphWidget("widget:review-morph", { x: 730, y: 70 }, 0.5);
  const collision = `${widget.id}/preview:window`;
  await verifyRejectedDrawings(page, {
    widget,
    drawings: [agentPlan(collision)],
    message: `Drawing and Morph widget share ID ${collision}`,
  });

  const plan = "agent-plan";
  const incoming = openBoardLayout(await exportBoard(page));
  incoming.widgets[widget.id] = widget;
  incoming.drawings = [...(incoming.drawings ?? []), agentPlan(plan)];
  page.once("dialog", (dialog) => {
    void dialog.accept();
  });
  await chooseBoardFile(page, saveBoardLayout(incoming));
  await verifyAgentPlan(page, widget);
  await page.reload();
  await verifyAgentPlan(page, widget);
  assert(await page.evaluate(() => window.playgroundWorld?.move("agent-plan", { x: 95, y: 285 })));
  const moved = await planBounds(page);
  assert.deepEqual(moved, { x: 95, y: 285, width: 22, height: 10 });
}

function planBounds(page: Page) {
  return page.evaluate(() => window.canvasIrFloor.scene().bounds("agent-plan", "geometry"));
}

async function verifyAgentPlan(page: Page, widget: ReturnType<typeof morphWidget>): Promise<void> {
  await page.waitForFunction(() => window.playgroundWorld?.list().includes("agent-plan"));
  assert.deepEqual(await planBounds(page), { x: 75, y: 260, width: 22, height: 10 });
  const reopened = openBoardLayout(await exportBoard(page));
  assert.deepEqual(reopened.widgets[widget.id], widget);
  assert(reopened.drawings?.some(({ groups }) => groups?.[0]?.id === "agent-plan"));
}
