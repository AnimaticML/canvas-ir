import { afterAll, expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import cvModule from "@techstark/opencv-js";
import { createPlay } from "@canvas-ir/world-example/play";
import { Vision } from "../src/ar/vision";
import type { Marker } from "../src/ar/vision";
import { moveIntent } from "../src/world-review/play-input";
import { MarkerMove, locateTabletop } from "../src/world-review/tabletop";

const source = await Bun.file(
  new URL(import.meta.resolve("@canvas-ir/world-example/play.world")),
).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

const selection = { objectId: "token", destinationId: "goal" };

const vision = new Vision(await Promise.resolve(cvModule));

afterAll(() => {
  vision.dispose();
});

function marker(id: number, x: number, y: number): Marker {
  return {
    id,
    pixels: [
      { x: x - 4, y: y - 4 },
      { x: x + 4, y: y - 4 },
      { x: x + 4, y: y + 4 },
      { x: x - 4, y: y + 4 },
    ],
  };
}

const corners = [marker(0, 30, 15), marker(1, 170, 15), marker(2, 170, 115), marker(3, 30, 115)];

const goal = [...corners, marker(10, 145, 65)];

function locatePiece(markers: readonly Marker[]) {
  return locateTabletop(markers, vision)?.piece?.position;
}

test("the rendered goal edge matches confirmation under skewed calibration", () => {
  const skewed = [marker(0, 70, 32), marker(1, 246, 16), marker(2, 288, 175), marker(3, 32, 151)];
  const sample = locateTabletop(skewed, vision);
  const top = sample?.outline[0];
  const bottom = sample?.outline[3];
  if (!top || !bottom) {
    throw new Error("Expected a projected goal edge");
  }
  const x = (top.x + bottom.x) / 2;
  const y = (top.y + bottom.y) / 2;
  const input = new MarkerMove(selection);
  input.observe(locatePiece([...skewed, marker(10, x - 3, y)]), 1);
  expect(input.ready(1)).toBe(false);
  input.observe(locatePiece([...skewed, marker(10, x + 3, y)]), 2);
  expect(input.ready(2)).toBe(true);
  expect(sample.piece).toBeUndefined();
  expect(locateTabletop(skewed.slice(1), vision)).toBeUndefined();
});

test("corner calibration ignores the movable marker and loss does not rearm a confirmed move", () => {
  const input = new MarkerMove(selection);
  input.observe(locatePiece(goal), 1);
  expect(input.ready(2)).toBe(true);
  input.observe(locatePiece(goal.slice(1)), 3);
  expect(input.confirm(4)).toBeUndefined();
  input.observe(locatePiece(goal), 6);
  expect(input.confirm(300)).toBeUndefined();
  input.observe(locatePiece(goal), 310);
  expect(input.confirm(311)).toEqual(selection);
  input.observe(locatePiece(corners), 312);
  input.observe(locatePiece(goal), 313);
  expect(input.confirm(314)).toBeUndefined();
  input.observe(locatePiece([...corners, marker(10, 85, 65)]), 315);
  input.observe(locatePiece(goal), 316);
  expect(input.confirm(317)).toEqual(selection);
});

test("marker and browser selections submit the same calibrated intent to Havok", () => {
  const marked = createPlay(source, wasm);
  const browser = createPlay(source, wasm);
  try {
    const input = new MarkerMove(selection);
    input.observe(locatePiece(goal), 1);
    input.observe(undefined, 2);
    expect(input.confirm(3)).toBeUndefined();
    input.observe(locatePiece(goal), 4);
    const confirmed = input.confirm(5);
    if (!confirmed) {
      throw new Error("Expected a confirmed move");
    }
    const byMarker = moveIntent(confirmed, "move-1");
    const byButton = moveIntent(selection, "move-1");
    expect(byMarker).toEqual(byButton);
    marked.session.submit({ tick: 1, intent: byMarker });
    browser.session.submit({ tick: 1, intent: byButton });
    marked.session.advanceToTick(120);
    browser.session.advanceToTick(120);
    expect(marked.session.outcomes()).toEqual(browser.session.outcomes());
    expect(marked.terminalEvents()).toEqual(browser.terminalEvents());
    expect(marked.terminalEvents()).toEqual([{ ...byButton, tick: 80, status: "completed" }]);
    expect(marked.session.read().state).toEqual(browser.session.read().state);
    expect(input.confirm(6)).toBeUndefined();
  } finally {
    marked.session.dispose();
    browser.session.dispose();
  }
});
