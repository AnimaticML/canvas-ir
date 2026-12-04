import assert from "node:assert/strict";
import type { Dialog, Page } from "playwright-core";
import { RecordingContext } from "canvas-ir";
import type { IRDocument } from "canvas-ir";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { D3_SAMPLE } from "../src/sample";
import { chooseBoardFile, exportBoard } from "./check-playground-files";

async function worldAutosave(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem("canvasIrPlaygroundWorld"));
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

async function verifyRejectedDrawings(
  page: Page,
  { drawings, message }: { drawings: IRDocument[]; message: string },
): Promise<void> {
  const activeSource = await exportBoard(page);
  const activeSave = await worldAutosave(page);
  assert(activeSave);
  const invalid = openBoardLayout(activeSource);
  invalid.drawings = drawings;
  const confirmations: string[] = [];
  const unexpected = (dialog: Dialog): void => {
    confirmations.push(dialog.message());
    void dialog.dismiss();
  };
  page.on("dialog", unexpected);
  try {
    await chooseBoardFile(page, saveBoardLayout(invalid));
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
