import { describe, expect, test } from "bun:test";
import { Actions, Gestures, wrapAngle, Viewport, wheelPixels, wheelZoom } from "../src";
import type { GestureHandlers } from "../src";

describe("viewport", () => {
  test("zooming at a point keeps the world point under it", () => {
    const viewport = new Viewport({ zoom: 1, x: 20, y: 10 });
    const anchor = { x: 300, y: 200 };
    const before = viewport.toWorld(anchor);
    viewport.zoomAt(2.5, anchor);
    const after = viewport.toWorld(anchor);
    expect(after.x).toBeCloseTo(before.x, 9);
    expect(after.y).toBeCloseTo(before.y, 9);
    expect(viewport.zoom).toBe(2.5);
  });

  test("limits hold for every change, and zoom stops at them with the anchor still", () => {
    const viewport = new Viewport({ zoom: 1, x: 0, y: 0 }, { minZoom: 0.45, maxZoom: 2.4 });
    viewport.zoomAt(10, { x: 100, y: 100 });
    expect(viewport.zoom).toBe(2.4);
    expect(viewport.toWorld({ x: 100, y: 100 }).x).toBeCloseTo(100, 9);
    viewport.set({ zoom: 0.01, x: 0, y: 0 });
    expect(viewport.zoom).toBe(0.45);
  });

  test("a clamp keeps the view in bounds", () => {
    // A 1000-wide picture in a 400-wide window, never panned past its edges.
    const clamp = (view: { zoom: number; x: number; y: number }) => ({
      ...view,
      x: Math.min(0, Math.max(400 - 1000 * view.zoom, view.x)),
    });
    const viewport = new Viewport({ zoom: 1, x: 0, y: 0 }, { clamp });
    viewport.panBy(100, 0);
    expect(viewport.view.x).toBe(0);
    viewport.panBy(-5000, 0);
    expect(viewport.view.x).toBe(-600);
  });

  test("matrices, screen and world agree, and listeners hear each change once", () => {
    const viewport = new Viewport({ zoom: 2, x: 5, y: -3 });
    const heard: number[] = [];
    const stop = viewport.onChange((view) => heard.push(view.zoom));
    expect(viewport.matrix).toEqual({ a: 2, b: 0, c: 0, d: 2, e: 5, f: -3 });
    expect(viewport.device(2)).toEqual({ a: 4, b: 0, c: 0, d: 4, e: 10, f: -6 });
    const w = viewport.toWorld(viewport.toScreen({ x: 7, y: 11 }));
    expect(w.x).toBeCloseTo(7, 12);
    expect(w.y).toBeCloseTo(11, 12);
    viewport.setMatrix({ a: 3, b: 0, c: 0, d: 3, e: 1, f: 2 });
    viewport.set(viewport.view);
    stop();
    viewport.zoomAt(2, { x: 0, y: 0 });
    expect(heard).toEqual([3]);
  });

  test("fit centers a rectangle", () => {
    const viewport = new Viewport();
    viewport.fit({ x: 100, y: 100, width: 200, height: 100 }, { width: 400, height: 400 }, 0);
    expect(viewport.zoom).toBe(2);
    expect(viewport.toScreen({ x: 200, y: 150 })).toEqual({ x: 200, y: 200 });
  });

  test("wheel lines and pages become pixels, and the zoom is symmetric", () => {
    expect(wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 }, 800)).toEqual({ x: 0, y: 99 });
    expect(wheelPixels({ deltaX: 0, deltaY: 1, deltaMode: 2 }, 800)).toEqual({ x: 0, y: 800 });
    expect(wheelZoom(100) * wheelZoom(-100)).toBeCloseTo(1, 12);
  });
});

/** Records what the gestures said. */
const recorder = () => {
  const said: string[] = [];
  const h: GestureHandlers = {
    press: () => said.push("press"),
    tap: (point) => said.push(`tap ${String(point.x)},${String(point.y)}`),
    dragStart: (event) => said.push(`dragStart ${String(event.start.x)},${String(event.start.y)}`),
    drag: (event) => said.push(`drag ${String(event.total.x)},${String(event.total.y)}`),
    dragEnd: (event) => said.push(`dragEnd ${String(event.total.x)},${String(event.total.y)}`),
    pinchStart: () => said.push("pinchStart"),
    pinch: (event) =>
      said.push(
        `pinch ${event.scale.toFixed(2)} ${String(event.center.x)},${String(event.center.y)}`,
      ),
    pinchEnd: () => said.push("pinchEnd"),
    cancel: () => said.push("cancel"),
    hover: () => said.push("hover"),
  };
  return { said, h };
};

describe("gestures", () => {
  test("a press that stays within the slop taps", () => {
    const { said, h } = recorder();
    const gestures = new Gestures(h);
    gestures.down(1, { x: 10, y: 10 });
    gestures.move(1, { x: 14, y: 12 });
    gestures.up(1, { x: 14, y: 12 });
    expect(said).toEqual(["press", "tap 14,12"]);
  });

  test("a press that moves past it drags, from where it began, and ends without a tap", () => {
    const { said, h } = recorder();
    const gestures = new Gestures(h, { slop: 6 });
    gestures.down(1, { x: 0, y: 0 });
    gestures.move(1, { x: 10, y: 0 });
    gestures.move(1, { x: 20, y: 5 });
    gestures.up(1, { x: 20, y: 5 });
    expect(said).toEqual(["press", "dragStart 0,0", "drag 10,0", "drag 20,5", "dragEnd 20,5"]);
  });

  test("a second finger cancels the press and pinches; the finger left does nothing until all are up", () => {
    const { said, h } = recorder();
    const gestures = new Gestures(h);
    gestures.down(1, { x: 0, y: 0 });
    gestures.move(1, { x: 20, y: 0 });
    gestures.down(2, { x: 100, y: 0 });
    gestures.move(2, { x: 120, y: 0 });
    expect(gestures.pinching).toBe(true);
    gestures.up(2);
    gestures.move(1, { x: 60, y: 0 });
    gestures.up(1);
    expect(said).toEqual([
      "press",
      "dragStart 0,0",
      "drag 20,0",
      "cancel",
      "pinchStart",
      "pinch 1.25 70,0",
      "pinchEnd",
    ]);
    // Clear again: the next press taps.
    gestures.down(3, { x: 5, y: 5 });
    gestures.up(3);
    expect(said.at(-1)).toBe("tap 5,5");
  });

  test("two fingers turning twist, clockwise on screen, the short way across the seam", () => {
    const twists: number[] = [];
    const gestures = new Gestures({ pinch: (event) => twists.push(event.twist) });
    gestures.down(1, { x: 0, y: 0 });
    gestures.down(2, { x: 100, y: 0 });
    // A quarter turn clockwise on screen (y down): the second finger swings below the first.
    gestures.move(2, { x: 0, y: 100 });
    expect(twists[0]).toBeCloseTo(Math.PI / 2);
    // From pointing left just above the seam to just below it is a small turn, not nearly a whole one.
    gestures.move(2, { x: -100, y: 1 });
    gestures.move(2, { x: -100, y: -1 });
    expect(Math.abs(twists.at(-1)!)).toBeLessThan(0.05);
    expect(wrapAngle(2.5 * Math.PI)).toBeCloseTo(Math.PI / 2);
    expect(wrapAngle(-2.5 * Math.PI)).toBeCloseTo(-Math.PI / 2);
    expect(wrapAngle(0.3)).toBeCloseTo(0.3);
  });

  test("a cancelled pointer ends the press without a tap, and hovering is only with nothing pressed", () => {
    const { said, h } = recorder();
    const gestures = new Gestures(h);
    gestures.move(9, { x: 1, y: 1 });
    gestures.down(1, { x: 0, y: 0 });
    gestures.move(9, { x: 1, y: 1 });
    gestures.cancel(1);
    gestures.up(1);
    expect(said).toEqual(["hover", "press", "cancel"]);
    expect(gestures.active).toBe(0);
  });
});

describe("actions", () => {
  test("a hit's path runs the innermost action, and a stale remover leaves a newer action", () => {
    const actions = new Actions();
    const ran: string[] = [];
    const off = actions.set("button", () => ran.push("old"));
    actions.set("button", { label: "Press", run: () => ran.push("new") });
    off();
    actions.set("card", () => ran.push("card"));
    expect(actions.run(["label", "button", "card"])).toBe(true);
    expect(actions.run("nothing")).toBe(false);
    expect(ran).toEqual(["new"]);
    expect(actions.list()).toEqual([{ id: "button", label: "Press" }, { id: "card" }]);
  });
});
