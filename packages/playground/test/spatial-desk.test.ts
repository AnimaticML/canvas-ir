import { fixedTheme } from "@canvas-ir/toolkit";
import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { RecordingContext, Scene } from "canvas-ir";
import { openBoardLayout, saveBoardLayout } from "../src/world/board-layout";
import { emptyLayout } from "../src/world/board-state";
import { BoardWorks } from "../src/world/board-works";
import { resolveFixtureWork, spatialDesk } from "../src/world/spatial-desk";
import { workPlacement } from "../src/world/work-placement";
import type { WorkResolver } from "../src/world/work-placement";

const recorder = {
  measureText: (text: string) => ({
    width: text.length * 17,
    actualBoundingBoxLeft: 0,
    actualBoundingBoxRight: text.length * 17,
    actualBoundingBoxAscent: 27,
    actualBoundingBoxDescent: 6,
    fontBoundingBoxAscent: 27,
    fontBoundingBoxDescent: 6,
  }),
};

test("spatial desk placements round-trip independently of their work's target and metadata", () => {
  const board = spatialDesk(recorder);
  const original = board.works["work:ride"];
  const reference = board.works["work:ride-reference"];
  assert(original && reference);
  const moved = workPlacement(original.id, { x: 375, y: 178 }, original.target);
  board.works[moved.id] = moved;
  const source = saveBoardLayout(board);
  const reopened = openBoardLayout(source);
  expect(reopened.works[moved.id]).toEqual(moved);
  expect(reopened.works[reference.id]).toEqual(reference);
  expect(resolveFixtureWork(moved.target)?.href).toBe("./game.html");
  expect(moved.target).toBe(reference.target);
  expect(source).not.toContain("./game.html");
  expect(source).not.toContain("Pelican Ride");
  expect(reopened.drawings).toHaveLength(2);
});

function renderedWorks(source: string, resolve: WorkResolver) {
  const cards: Record<string, { label: unknown; text: string[] }> = {};
  const works = new BoardWorks(
    {
      boxOf: () => null,
      scene: new Scene({ version: 1, ops: [] }),
      selected: [],
      on: () => () => {},
      drawGroup(id, draw, meta) {
        const context = new RecordingContext(recorder);
        draw(context);
        cards[id] = {
          label: meta?.label,
          text: context.getDocument().ops.flatMap((op) => (op.kind === "text" ? [op.text] : [])),
        };
      },
      render() {},
      reveal() {},
      stopFlight() {},
      select() {},
      exists: () => false,
    },
    openBoardLayout(source),
    { resolve, colors: () => fixedTheme().colors(), commit() {} },
  );
  works.restore();
  return cards;
}

test("reopening resolves current work and masks both placements when access is lost", () => {
  const board = emptyLayout();
  const target = "doc:4/fc";
  const first = workPlacement("work:first", { x: 12, y: 23 }, target);
  const second = workPlacement("work:second", { x: 42, y: 53 }, target);
  board.works = { [first.id]: first, [second.id]: second };
  const documents = new Map([[target, { title: "First title", type: "Script", href: "/before" }]]);
  const resolve: WorkResolver = (id) => documents.get(id);
  const source = saveBoardLayout(board);
  expect(renderedWorks(source, resolve)[first.id]?.text).toEqual(["First title", "Script"]);

  documents.set(target, { title: "New title", type: "Script", href: "/after" });
  const renamed = renderedWorks(source, resolve);
  for (const { id, target: link } of Object.values(openBoardLayout(source).works)) {
    expect(renamed[id]).toEqual({ label: "New title, Script", text: ["New title", "Script"] });
    expect(resolve(link)?.href).toBe("/after");
  }

  documents.delete(target);
  const reopened = openBoardLayout(source);
  expect(reopened.works).toEqual(board.works);
  expect(renderedWorks(source, resolve)).toEqual({
    [first.id]: { label: "Unavailable work", text: ["Unavailable work"] },
    [second.id]: { label: "Unavailable work", text: ["Unavailable work"] },
  });
  for (const privateValue of ["First title", "New title", "Script", "/before", "/after"]) {
    expect(saveBoardLayout(reopened)).not.toContain(privateValue);
  }
});
