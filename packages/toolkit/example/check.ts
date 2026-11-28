// Builds the example, opens it in Chromium and drives it as a person would: drags a card, presses buttons with the
// pointer and with the keyboard on the accessibility mirror, pans, zooms with the wheel and with two fingers, lets a
// second finger cancel a drag, undoes, and uses the controls card over the board. Run with `bun run --cwd packages/toolkit check`.
import { chromium } from "playwright-core";
import { nth } from "../src/nth";

const out = new URL("./dist/", import.meta.url).pathname;

const built = await Bun.build({
  entrypoints: [
    new URL("./index.html", import.meta.url).pathname,
    new URL("./board.html", import.meta.url).pathname,
    new URL("./react.html", import.meta.url).pathname,
  ],
  outdir: out,
  minify: false,
});

if (!built.success) {
  throw new AggregateError(built.logs, "build failed");
}

const server = Bun.serve({
  port: 0,
  fetch: async (r) => {
    const path = new URL(r.url).pathname;
    const f = Bun.file(out + (path === "/" ? "index.html" : path.slice(1)));
    return (await f.exists()) ? new Response(f) : new Response("", { status: 404 });
  },
});

const executablePath = process.env["CHROMIUM_PATH"];

const browser = await chromium.launch(executablePath ? { executablePath } : {});

const page = await browser.newPage({ viewport: { width: 900, height: 600 } });

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(String(error)));

await page.goto(`http://localhost:${String(server.port)}/`);

await page.waitForFunction(() => "example" in window);

type State = {
  cards: { id: string; x: number; y: number; count: number }[];
  history: number;
  view: { zoom: number; x: number; y: number };
};

const state = (): Promise<State> =>
  page.evaluate(() => {
    const e = (window as any).example;
    return { cards: e.doc.cards, history: e.history.length, view: e.viewport.view };
  });

const card = async (id: string) => (await state()).cards.find((card) => card.id === id)!;

const failures: string[] = [];

const expect = (ok: boolean, what: string) => {
  console.log(`${ok ? "✓" : "✗"} ${what}`);
  if (!ok) {
    failures.push(what);
  }
};

// The board's canvas starts 40px down; the view starts at (40, 40), zoom 1.
const screen = async (x: number, y: number) => {
  const view = (await state()).view;
  return { x: x * view.zoom + view.x, y: y * view.zoom + view.y + 40 };
};

// A title bar dragged by (100, 50) moves its card by that, committed once.
let pointP = await screen(300 + 60, 30 + 14);

await page.mouse.move(pointP.x, pointP.y);

await page.mouse.down();

for (let i = 1; i <= 5; i++) {
  await page.mouse.move(pointP.x + 20 * i, pointP.y + 10 * i);
}

await page.mouse.up();

let cardS = await card("sketch");

expect(
  cardS.x === 400 && cardS.y === 80 && (await state()).history === 1,
  "dragging a title bar moves the card and commits once",
);

// A press on a button runs its action; a tiny wobble is still a tap.
pointP = await screen(40 + 40, 60 + 110 - 22);

await page.mouse.move(pointP.x, pointP.y);

await page.mouse.down();

await page.mouse.move(pointP.x + 3, pointP.y + 2);

await page.mouse.up();

expect((await card("idea")).count === 1, "a tap on a button runs its action");

// The accessibility mirror's button runs the same action from the keyboard.
await page.waitForSelector('[aria-label="Press Shot"]');

await page.focus('[aria-label="Press Shot"]');

await page.keyboard.press("Enter");

expect((await card("shot")).count === 1, "Enter on the mirrored button runs the same action");

// Dragging empty board pans without touching the document.
const before = await state();

await page.mouse.move(700, 500);

await page.mouse.down();

await page.mouse.move(650, 470, { steps: 4 });

await page.mouse.up();

let after = await state();

expect(
  after.view.x === before.view.x - 50 &&
    after.view.y === before.view.y - 30 &&
    after.history === before.history,
  "dragging empty board pans and changes nothing else",
);

// The first ambiguous burst pans immediately, then the learned wheel zooms around the pointer.
const anchor = { x: 450, y: 300 };

const beforeWheel = after.view;

await page.evaluate(({ x, y }) => {
  const board = document.getElementById("board")!;
  for (let i = 0; i < 3; i++) {
    board.dispatchEvent(new WheelEvent("wheel", { clientX: x, clientY: y, deltaY: -100 }));
  }
}, anchor);

after = await state();

expect(
  after.view.zoom === beforeWheel.zoom && after.view.y === beforeWheel.y + 300,
  "the ambiguous wheel burst pans immediately",
);

await page.waitForTimeout(120);

const worldBefore = {
  x: (anchor.x - after.view.x) / after.view.zoom,
  y: (anchor.y - 40 - after.view.y) / after.view.zoom,
};

await page.mouse.move(anchor.x, anchor.y);

await page.mouse.wheel(0, -300);

await page.waitForTimeout(50);

after = await state();

const worldAfter = {
  x: (anchor.x - after.view.x) / after.view.zoom,
  y: (anchor.y - 40 - after.view.y) / after.view.zoom,
};

expect(
  after.view.zoom > 1.2 &&
    Math.abs(worldAfter.x - worldBefore.x) < 1e-6 &&
    Math.abs(worldAfter.y - worldBefore.y) < 1e-6,
  "the wheel zooms around the pointer",
);

// Touch: two fingers spreading zoom in; a second finger during a card drag puts the card back uncommitted.
const touch = (type: string, id: number, x: number, y: number) =>
  page.evaluate(
    ([type, id, x, y]) => {
      const element = document.getElementById("board")!;
      element.dispatchEvent(
        new PointerEvent(type, {
          pointerId: id,
          pointerType: "touch",
          clientX: x,
          clientY: y,
          bubbles: true,
          isPrimary: id === 1,
        }),
      );
    },
    [type, id, x, y] as const,
  );

const valueZ0 = (await state()).view.zoom;

await touch("pointerdown", 1, 300, 300);

await touch("pointerdown", 2, 400, 300);

await touch("pointermove", 2, 450, 300);

await touch("pointerup", 2, 450, 300);

await touch("pointermove", 1, 200, 300);

await touch("pointerup", 1, 200, 300);

after = await state();

expect(
  Math.abs(after.view.zoom / valueZ0 - 1.5) < 1e-6,
  "two fingers spreading by half again zoom by half again",
);

expect(
  after.cards.find((card) => card.id === "idea")!.count === 1,
  "the finger left after a pinch neither taps nor drags",
);

const valueH0 = (await state()).history;

const sketch0 = await card("sketch");

pointP = await screen(sketch0.x + 60, sketch0.y + 14);

await touch("pointerdown", 1, pointP.x, pointP.y);

await touch("pointermove", 1, pointP.x + 40, pointP.y);

await touch("pointermove", 1, pointP.x + 80, pointP.y);

await touch("pointerdown", 2, pointP.x + 200, pointP.y + 100);

await touch("pointerup", 2, pointP.x + 200, pointP.y + 100);

await touch("pointerup", 1, pointP.x + 80, pointP.y);

cardS = await card("sketch");

expect(
  cardS.x === sketch0.x && cardS.y === sketch0.y && (await state()).history === valueH0,
  "a second finger cancels a card drag: it goes back and nothing is committed",
);

// Undo is the application's: it steps back through what was committed.
await page.keyboard.press("Control+z");

await page.keyboard.press("Control+z");

await page.keyboard.press("Control+z");

cardS = await card("sketch");

expect(
  cardS.x === 300 && cardS.y === 30 && (await state()).history === 0,
  "undo steps back through the application's own history",
);

// The controls card: a layer over the board whose widgets call back into the page, which commits.
type More = {
  cards: number;
  bend: number;
  controls: { x: number; y: number };
  at: { x: number; y: number };
  link: { x: number; y: number; width: number; height: number } | null;
};

const more = (): Promise<More> =>
  page.evaluate(() => {
    const e = (window as any).example;
    return {
      cards: e.doc.cards.length,
      bend: e.doc.bend,
      controls: e.doc.controls,
      at: e.controls.position,
      link: e.scene.bounds("board/link:idea-sketch"),
    };
  });

const click = async (x: number, y: number) => {
  const point = await screen(x, y);
  await page.mouse.click(point.x, point.y);
};

// Back to where the view started, so the card is on screen.
await page.evaluate(() => (window as any).example.viewport.set({ zoom: 1, x: 40, y: 40 }));

await page.waitForTimeout(50);

const snapshotM = await more();

const valueH1 = (await state()).history;

// "Add a card" is 12 px into the card's content, under its 38 px title.
await click(snapshotM.controls.x + 110, snapshotM.controls.y + 38 + 27);

let snapshotM2 = await more();

expect(
  snapshotM2.cards === snapshotM.cards + 1 && (await state()).history === valueH1 + 1,
  "a button on the controls card adds a card through the page's commit",
);

// Dragging the bend slider across is one step to undo, and the connectors are drawn again bowed the other way.
const track = { x0: snapshotM.controls.x + 12 + 72, x1: snapshotM.controls.x + 12 + 196 - 52 };

let pointQ = await screen(track.x0 + 2, snapshotM.controls.y + 38 + 68);

await page.mouse.move(pointQ.x, pointQ.y);

await page.mouse.down();

const end = await screen(track.x1 + 20, snapshotM.controls.y + 38 + 68);

await page.mouse.move(end.x, end.y, { steps: 6 });

await page.mouse.up();

snapshotM2 = await more();

expect(
  snapshotM2.bend === 0.5 && (await state()).history === valueH1 + 2,
  "the bend slider sets the document's bend, as one step",
);

expect(
  JSON.stringify(snapshotM2.link) !== JSON.stringify(snapshotM.link),
  "the connectors are drawn again for the new bend",
);

// The knob and the round button are the page's own drawing on the toolkit's behaviours: dragging the knob up turns it
// by how far the drag went, wherever it began, and the slider follows; the round button straightens the connectors.
const knobAt = await screen(snapshotM.controls.x + 40, snapshotM.controls.y + 38 + 122);

const valueHk = (await state()).history;

const turn = async (dy: number, dx = 0) => {
  await page.mouse.move(knobAt.x + dx, knobAt.y);
  await page.mouse.down();
  await page.mouse.move(knobAt.x + dx, knobAt.y + dy, { steps: 5 });
  await page.mouse.up();
  return (await more()).bend;
};

const down40 = await turn(40);

const up20 = await turn(-20, 6);

const sliderNow = await page.evaluate(
  () => (window as any).example.controls.get("bend").state.value,
);

expect(
  Math.abs(down40 - 0.1) < 1e-9 && Math.abs(up20 - 0.3) < 1e-9 && sliderNow === up20,
  `the knob turns by how far it is dragged, from where it was (${String(down40)}, then ${String(up20)}), and the slider follows`,
);

await click(snapshotM.controls.x + 196 - 40 + 12, snapshotM.controls.y + 38 + 122);

snapshotM2 = await more();

expect(snapshotM2.bend === 0, "the round button straightens the connectors");

const mirrored = await page.evaluate(() =>
  Array.from(document.querySelectorAll("[role=slider], [role=button]"), (element) =>
    element.getAttribute("aria-label"),
  ),
);

expect(
  mirrored.includes("Bend knob") && mirrored.includes("Straighten"),
  "both are in the accessibility mirror, as a slider and a button",
);

// The page keeps a run of bend changes as one step, so undo straightens back to where the knob left it.
await page.keyboard.press("Control+z");

snapshotM2 = await more();

expect(
  Math.abs(snapshotM2.bend - 0.3) < 1e-9 && (await state()).history === valueHk,
  `undo puts back what the knob set (${String(snapshotM2.bend)})`,
);

// The card's frame drags it over the board; the move is committed when the drag ends, and undo puts it back.
pointQ = await screen(snapshotM.controls.x + 60, snapshotM.controls.y + 18);

await page.mouse.move(pointQ.x, pointQ.y);

await page.mouse.down();

await page.mouse.move(pointQ.x + 60, pointQ.y + 40, { steps: 5 });

await page.mouse.up();

snapshotM2 = await more();

expect(
  snapshotM2.controls.x > snapshotM.controls.x + 20 &&
    snapshotM2.at.x === snapshotM2.controls.x &&
    (await state()).history === valueH1 + 3,
  "dragging the controls card commits its new place once",
);

await page.keyboard.press("Control+z");

snapshotM2 = await more();

expect(
  snapshotM2.controls.x === snapshotM.controls.x &&
    snapshotM2.at.x === snapshotM.controls.x &&
    snapshotM2.at.y === snapshotM.controls.y,
  "undo puts the controls card back",
);

// A connector holds on to the cards it joins: when a card moves, the arrow is drawn edge to edge again.
const linkBefore = (await more()).link!;

const cardSk = await card("sketch");

pointQ = await screen(cardSk.x + 60, cardSk.y + 14);

await page.mouse.move(pointQ.x, pointQ.y);

await page.mouse.down();

await page.mouse.move(pointQ.x, pointQ.y + 120, { steps: 5 });

await page.mouse.up();

const linkAfter = (await more()).link!;

expect(
  linkAfter.y + linkAfter.height > linkBefore.y + linkBefore.height + 40,
  "a connector follows the card it holds",
);

// The board example: a toolkit Board with a document of its own.
await page.setViewportSize({ width: 1400, height: 800 });

await page.goto(`http://localhost:${String(server.port)}/board.html`);

await page.waitForFunction(() => "boardExample" in window);

// The picture is loaded by URL through the image registry, then drawn on the board by its key.
await page
  .waitForFunction(() => !!(window as any).boardExample.board.scene.getGroup("pin"), null, {
    timeout: 5000,
  })
  .catch(() => {});

await page.waitForTimeout(100);

const pin = await page.evaluate(() => {
  const e = (window as any).boardExample;
  const s = e.board.scene;
  const op = s.document.ops.find(
    (o: any) => o.kind === "image" && s.groupChain(o.id).includes("pin"),
  );
  const canvas = document.getElementById("board") as HTMLCanvasElement;
  const box = canvas.getBoundingClientRect();
  // A point on the pin's red head, on the board's canvas in device pixels.
  const dpr = canvas.width / box.width;
  const pixelX = canvas
    .getContext("2d")!
    .getImageData(Math.round((700 + 152) * dpr), Math.round((20 + 240) * dpr), 1, 1).data;
  return {
    src: op?.image.src ?? null,
    outline: (op?.image.outline?.length ?? 0) > 0,
    committed: e.changes.includes("drawn"),
    px: [...pixelX],
  };
});

expect(
  pin.src === "pin" && pin.outline && pin.committed,
  `board: a picture loaded through the image registry is recorded by its key, with its outline, and committed (${String(pin.src)})`,
);

expect(
  nth(pin.px, 0) > 200 && nth(pin.px, 1) < 80,
  `board: the renderer draws it from the registry (${pin.px.join(",")})`,
);

type B = { changes: string[]; history: number; groups: string[]; tool: string; zoom: number };

const b = (): Promise<B> =>
  page.evaluate(() => {
    const e = (window as any).boardExample;
    return {
      changes: [...e.changes],
      history: e.history.length,
      groups: e.doc.map((d: any) => d.groups.find((g: any) => g.parent === undefined).id),
      tool: e.board.tools.current,
      zoom: e.board.viewport.zoom,
    };
  });

const box = (id: string) =>
  page.evaluate((id) => (window as any).boardExample.board.scene.bounds(id), id);

// The view is (700, 20) at zoom 1, under a 40 px header.
const at = (x: number, y: number) => ({ x: x + 700, y: y + 60 });

const drag = async (
  from: { x: number; y: number },
  point: { x: number; y: number },
  ctrl = false,
) => {
  if (ctrl) {
    await page.keyboard.down("Control");
  }
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + point.x, from.y + point.y, { steps: 6 });
  await page.mouse.up();
  if (ctrl) {
    await page.keyboard.up("Control");
  }
  await page.waitForTimeout(50);
};

const idea0 = await box("idea");

const link0 = await box("idea-sketch");

// Ctrl turns snapping off, so the shape moves by exactly the pointer.
await drag(at(150, 125), { x: 60, y: 120 }, true);

let idea1 = await box("idea");

let snapshotBs = await b();

expect(
  Math.abs(idea1.x - idea0.x - 60) < 0.01 &&
    Math.abs(idea1.y - idea0.y - 120) < 0.01 &&
    snapshotBs.changes.join() === "drawn,moved",
  "board: a drag moves a shape and the page commits it once",
);

expect(
  JSON.stringify(await box("idea-sketch")) !== JSON.stringify(link0),
  "board: the arrows on it are drawn again",
);

await page.keyboard.press("Control+z");

await page.waitForTimeout(50);

idea1 = await box("idea");

expect(
  Math.abs(idea1.x - idea0.x) < 0.01 &&
    Math.abs(idea1.y - idea0.y) < 0.01 &&
    JSON.stringify(await box("idea-sketch")) === JSON.stringify(link0),
  "board: undo loads the last document back, arrows and all",
);

// A tool from the card, then a rectangle on empty board.
const tb = await page.evaluate(() =>
  (window as any).boardExample.board.cards.scene.bounds("card-toolbar:tool-rect"),
);

await page.mouse.click(tb.x + 700 + tb.width / 2, tb.y + 60 + tb.height / 2);

snapshotBs = await b();

expect(snapshotBs.tool === "rect", "board: a button on the toolkit's toolbar picks a tool");

await drag(at(150, 330), { x: 120, y: 70 });

snapshotBs = await b();

const rect = snapshotBs.groups.find((text) => text.startsWith("drawn-rect"));

expect(
  !!rect && snapshotBs.changes.at(-1) === "drawn",
  "board: the rectangle tool draws, and the page commits it",
);

await page.waitForTimeout(300);

const inspected = await page.evaluate(
  () => document.querySelector('[aria-label="Selection"]')?.textContent ?? "",
);

expect(inspected.includes(rect!), "board: the inspector shows what was drawn, selected");

// An arrow from the new rectangle to the round shape holds on to both.
await page.keyboard.press("a");

const r = await box(rect!);

await drag(at(r.x + r.width / 2, r.y + r.height / 2), {
  x: 360 + 70 - (r.x + r.width / 2),
  y: 240 + 45 - (r.y + r.height / 2),
});

snapshotBs = await b();

const made = snapshotBs.groups.find((text) => text.startsWith("drawn-arrow"));

expect(
  !!made && snapshotBs.changes.at(-1) === "connected",
  "board: the arrow tool joins two shapes, and the page commits it",
);

await page.keyboard.press("v");

const arrow0 = await box(made!);

await drag(at(360 + 70, 240 + 45), { x: 150, y: 60 }, true);

expect(
  JSON.stringify(await box(made!)) !== JSON.stringify(arrow0),
  "board: the new arrow follows the shape it holds",
);

// Delete what is selected (the shape just dragged), and undo puts it back.
await page.keyboard.press("Delete");

snapshotBs = await b();

expect(
  !snapshotBs.groups.includes("shot") && snapshotBs.changes.at(-1) === "removed",
  "board: Delete removes the selection, and the page commits it",
);

await page.keyboard.press("Control+z");

snapshotBs = await b();

expect(snapshotBs.groups.includes("shot"), "board: undo brings it back");

// The clean arrow: dashed, in right angles, labelled, and it follows the shape it holds too.
type CleanOp = { kind: string; dash: number[] | null; text: string | null };

const cleanOps = () =>
  page.evaluate((): CleanOp[] => {
    const s = (window as any).boardExample.board.scene;
    return s.document.ops
      .filter((o: any) => s.groupChain(o.id).includes("idea-shot"))
      .map((o: any) => ({ kind: o.kind, dash: o.stroke?.lineDash ?? null, text: o.text ?? null }));
  });

const clean0 = await cleanOps();

expect(
  clean0.some((op) => op.kind === "stroke" && op.dash?.length === 2) &&
    clean0.some((op) => op.text === "draft"),
  "board: a clean arrow is drawn dashed, with its label",
);

const cleanBox0 = await box("idea-shot");

const shotBox = await box("shot");

await drag(at(shotBox.x + shotBox.width / 2, shotBox.y + shotBox.height / 2), { x: 0, y: 80 });

expect(
  JSON.stringify(await box("idea-shot")) !== JSON.stringify(cleanBox0),
  "board: the clean arrow follows the shape it holds",
);

await page.keyboard.press("Control+z");

// Two fingers pinch the board.
const z = (await b()).zoom;

const t = (type: string, id: number, x: number, y: number) =>
  page.evaluate(
    ([type, id, x, y]) => {
      document.getElementById("board")!.dispatchEvent(
        new PointerEvent(type, {
          pointerId: id,
          pointerType: "touch",
          clientX: x,
          clientY: y,
          bubbles: true,
        }),
      );
    },
    [type, id, x, y] as const,
  );

await t("pointerdown", 21, 700, 500);

await t("pointerdown", 22, 800, 500);

await t("pointermove", 22, 900, 500);

await t("pointerup", 22, 900, 500);

await t("pointerup", 21, 700, 500);

expect(Math.abs((await b()).zoom / z - 2) < 1e-6, "board: two fingers pinch it");

// What the page passed in, the board and the cards use; disposing takes them off the page.
const passed = await page.evaluate(() => {
  const e = (window as any).boardExample;
  return {
    same: e.board.text === e.text && e.cards.text === e.text,
    inStage: e.text.element.parentElement?.id,
    accent: e.cards.colors.accent,
  };
});

expect(
  passed.same && passed.inStage === "stage" && passed.accent === "#0d9488",
  "board: the text input and theme the page passes in are the ones used",
);

await page.evaluate(() => (window as any).boardExample.panels.toolbar.dispose());

const toolbarGone = await page.evaluate(
  () =>
    (window as any).boardExample.cards.scene.getGroup("card-toolbar") === undefined &&
    !(window as any).boardExample.cards.scene.bounds("card-toolbar:tool-rect"),
);

expect(toolbarGone, "board: a disposed panel leaves the board");

await page.evaluate(() => (window as any).boardExample.dispose());

const gone0 = await page.evaluate(() => {
  const e = (window as any).boardExample;
  return {
    zoom: e.board.viewport.zoom,
    view: JSON.stringify(e.board.viewport.view),
    tool: e.board.tools.current,
    selected: e.board.selection.length,
    mirrors: document.querySelectorAll(".canvas-ir-a11y").length,
    sinks: document.querySelectorAll("textarea").length,
  };
});

await page.mouse.move(900, 400);

await page.mouse.wheel(0, 300);

await drag({ x: 1000, y: 500 }, { x: 80, y: 40 });

await page.keyboard.press("r");

await t("pointerdown", 31, 700, 500);

await t("pointerdown", 32, 800, 500);

await t("pointermove", 32, 900, 500);

await t("pointerup", 32, 900, 500);

await t("pointerup", 31, 700, 500);

await page.waitForTimeout(100);

const gone1 = await page.evaluate(() => {
  const e = (window as any).boardExample;
  return {
    zoom: e.board.viewport.zoom,
    view: JSON.stringify(e.board.viewport.view),
    tool: e.board.tools.current,
    selected: e.board.selection.length,
  };
});

expect(
  gone1.zoom === gone0.zoom &&
    gone1.view === gone0.view &&
    gone1.tool === gone0.tool &&
    gone1.selected === gone0.selected,
  "board: once disposed, the wheel, pointer, pinch and keys change nothing",
);

expect(
  gone0.mirrors === 0 && gone0.sinks === 0,
  `board: disposing takes the mirrors and the text input off the page (${String(gone0.mirrors)} mirrors, ${String(gone0.sinks)} textareas)`,
);

// The board in React: made when its stage mounts, with what the app's setup drew; gone when it unmounts, again on a remount.
await page.setViewportSize({ width: 900, height: 600 });

await page.goto(`http://localhost:${String(server.port)}/react.html`);

await page
  .waitForFunction(() => !!(window as any).reactExample?.board, null, { timeout: 5000 })
  .catch(() => {});

await page.waitForTimeout(100);

type R = {
  log: string[];
  made: boolean;
  hello: boolean;
  mirrors: number;
  sinks: number;
  canvases: number;
};

const rs = (): Promise<R> =>
  page.evaluate(() => {
    const e = (window as any).reactExample;
    return {
      log: [...e.log],
      made: !!e.board,
      hello: !!e.board?.scene.getGroup("hello"),
      mirrors: document.querySelectorAll(".canvas-ir-a11y").length,
      sinks: document.querySelectorAll("textarea").length,
      canvases: document.querySelectorAll("canvas").length,
    };
  });

let snapshotRr = await rs();

const blue = await page.evaluate(() => {
  const canvas = document.querySelectorAll("canvas")[0] as HTMLCanvasElement;
  const dpr = canvas.width / canvas.getBoundingClientRect().width;
  return [
    ...canvas.getContext("2d")!.getImageData(Math.round(160 * dpr), Math.round(130 * dpr), 1, 1)
      .data,
  ];
});

expect(
  snapshotRr.made &&
    snapshotRr.hello &&
    snapshotRr.log.join() === "setup" &&
    snapshotRr.canvases === 3,
  `react: useBoard makes the board when its stage mounts and runs the setup once (${snapshotRr.log.join()})`,
);

expect(
  nth(blue, 2) > 200 && nth(blue, 0) < 80,
  `react: the board draws what the setup put on it (${blue.join(",")})`,
);

await page.click("#toggle");

await page.waitForTimeout(50);

snapshotRr = await rs();

expect(
  !snapshotRr.made &&
    snapshotRr.log.join() === "setup,cleanup" &&
    snapshotRr.canvases === 0 &&
    snapshotRr.mirrors === 0 &&
    snapshotRr.sinks === 0,
  `react: unmounting runs the cleanup and disposes the board (${String(snapshotRr.mirrors)} mirrors, ${String(snapshotRr.sinks)} textareas)`,
);

await page.click("#toggle");

await page.waitForTimeout(50);

snapshotRr = await rs();

expect(
  snapshotRr.made && snapshotRr.hello && snapshotRr.log.join() === "setup,cleanup,setup",
  "react: mounting again makes a new board",
);

expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join("; ")}` : ""}`);

await browser.close();

server.stop();

if (failures.length) {
  process.exit(1);
}
