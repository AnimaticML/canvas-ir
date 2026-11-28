// A small board built only from public imports: cards with title bars to drag, a button on each, connectors between
// them, and a card of controls over the board, panned and zoomed by mouse, wheel, trackpad or two fingers, with the
// accessibility mirror reading and pressing the same buttons. Its document is a plain object with its own undo: the
// toolkit decides what the pointers did and draws its parts, and this page decides what that means and keeps it.
import { AccessibilityLayer, RecordingContext, Renderer, Scene } from "canvas-ir";
import type { Point, Rect } from "canvas-ir";
import {
  Actions,
  CardLayer,
  Gestures,
  Viewport,
  WheelGesture,
  bindGestures,
  button,
  drawArrow,
  mountCanvas,
  pressable,
  ranged,
  route,
  slider,
  wheelZoom,
} from "@canvas-ir/toolkit";
import { nth } from "../src/nth";

interface Card {
  readonly id: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly count: number;
}

interface Doc {
  readonly cards: readonly Card[];
  readonly links: readonly { readonly from: string; readonly to: string }[];
  /** How far every connector bows, set from the controls card. */
  readonly bend: number;
  /** Where the controls card is: moving it is an edit like any other, so undo puts it back. */
  readonly controls: Point;
}

const WIDTH = 180;

const HEIGHT = 110;

const BAR = 28;

// The application's document and its history: the toolkit never sees either.
let doc: Doc = {
  cards: [
    { id: "idea", title: "Idea", x: 40, y: 60, count: 0 },
    { id: "sketch", title: "Sketch", x: 300, y: 30, count: 0 },
    { id: "shot", title: "Shot", x: 300, y: 230, count: 0 },
  ],
  links: [
    { from: "idea", to: "sketch" },
    { from: "idea", to: "shot" },
  ],
  bend: 0.15,
  controls: { x: 40, y: 260 },
};

const history: Doc[] = [];

/** What the last commit changed, so a slider's run of changes is one step to undo. */
let lastKind: string | null = null;

const commit = (next: Doc, kind: string | null = null): void => {
  if (kind === null || kind !== lastKind) {
    history.push(doc);
  }
  lastKind = kind;
  doc = next;
  draw(doc);
};

const undo = (): void => {
  const was = history.pop();
  lastKind = null;
  if (was) {
    doc = was;
    draw(doc);
  }
};

const moved = (doc: Doc, id: string, dx: number, dy: number): Doc => ({
  ...doc,
  cards: doc.cards.map((card) =>
    card.id === id ? { ...card, x: card.x + dx, y: card.y + dy } : card,
  ),
});

// Drawing: everything under one "board" group, recorded again when the document changes. The view never re-records.
const record = (doc: Doc) => {
  const ctx = new RecordingContext();
  ctx.beginGroup({ id: "board" });
  const byId = new Map(doc.cards.map((card) => [card.id, card]));
  for (const link of doc.links) {
    const cardA = byId.get(link.from);
    const cardB = byId.get(link.to);
    if (!cardA || !cardB) {
      continue;
    }
    ctx.beginGroup({
      id: `link:${link.from}-${link.to}`,
      meta: { role: "img", label: `${cardA.title} leads to ${cardB.title}` },
    });
    // Each end holds on to its card, so the arrow follows a card as it is dragged, edge to edge.
    const connector = {
      kind: "arrow",
      from: { key: cardA.id, x: cardA.x, y: cardA.y },
      to: { key: cardB.id, x: cardB.x, y: cardB.y },
      bend: doc.bend,
      color: "#7a8aa0",
      seed: 7,
    } as const;
    const ends = route(connector, (key) => {
      const card = byId.get(key);
      return card ? ({ x: card.x, y: card.y, width: WIDTH, height: HEIGHT } satisfies Rect) : null;
    });
    drawArrow(ctx, ends, connector);
    ctx.endGroup();
  }
  for (const cardC of doc.cards) {
    ctx.beginGroup({
      id: `card:${cardC.id}`,
      meta: { role: "region", label: `${cardC.title} card` },
    });
    ctx.beginPath();
    ctx.roundRect(cardC.x, cardC.y, WIDTH, HEIGHT, 10);
    ctx.fillStyle = "#fffdf8";
    ctx.fill();
    ctx.strokeStyle = "#9a9d97";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginGroup({ id: `card:${cardC.id}/title`, meta: { label: `Move ${cardC.title}` } });
    ctx.beginPath();
    ctx.roundRect(cardC.x, cardC.y, WIDTH, BAR, [10, 10, 0, 0]);
    ctx.fillStyle = "#ece9e1";
    ctx.fill();
    ctx.fillStyle = "#2a2c2a";
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText(cardC.title, cardC.x + 12, cardC.y + 19);
    ctx.endGroup();
    ctx.fillStyle = "#4a4d4a";
    ctx.font = "13px system-ui, sans-serif";
    ctx.fillText(`Pressed ${String(cardC.count)} times`, cardC.x + 12, cardC.y + BAR + 28);
    ctx.beginGroup({
      id: `card:${cardC.id}/add`,
      meta: { role: "button", label: `Press ${cardC.title}` },
    });
    ctx.beginPath();
    ctx.roundRect(cardC.x + 12, cardC.y + HEIGHT - 36, 72, 26, 6);
    ctx.fillStyle = "#1b5293";
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText("Press", cardC.x + 30, cardC.y + HEIGHT - 18);
    ctx.endGroup();
    ctx.endGroup();
  }
  ctx.endGroup();
  return ctx.getDocument();
};

const stage = document.getElementById("stage")!;

const canvas = document.getElementById("board") as HTMLCanvasElement;

const cardCanvas = document.getElementById("cards") as HTMLCanvasElement;

// Recorded through replaceGroup from the start, so the ids are the same ("board/card:…") before and after a change.
const scene = new Scene({ version: 1, ops: [] });

scene.replaceGroup("board", record(doc));

const renderer = new Renderer(scene, canvas.getContext("2d")!, { background: "#f4f2ec" });

const viewport = new Viewport({ zoom: 1, x: 40, y: 40 }, { minZoom: 0.25, maxZoom: 4 });

// What the buttons do, by group id, for a tap and for Enter on the mirror alike.
const actions = new Actions();

const bindActions = (document: Doc): void => {
  actions.clear();
  for (const card of document.cards) {
    actions.set(`board/card:${card.id}/add`, {
      label: `Press ${card.title}`,
      run: () => {
        commit({
          ...doc,
          cards: doc.cards.map((x) => (x.id === card.id ? { ...x, count: x.count + 1 } : x)),
        });
      },
    });
  }
};

const a11y = new AccessibilityLayer(scene, stage, { onActivate: (id) => actions.run(id) });

// A card of controls over the board, on a layer of its own: it pans and zooms with the board but isn't in its drawing.
// Its widgets call back into this page, which commits; dragging its frame moves it, committed when the drag ends.
const layer = new CardLayer(cardCanvas, stage, {
  recorder: {},
  onCursor: (cursor) => (canvas.style.cursor = cursor ?? ""),
  onFocus: () => {},
});

let added = 0;

const controls = layer.card({
  id: "controls",
  title: "Controls",
  x: doc.controls.x,
  y: doc.controls.y,
  width: 220,
  build: (card, width) => {
    card.mount(
      button({
        id: "add",
        panel: card,
        box: { x: 12, y: 12, w: width - 24, h: 30 },
        text: "Add a card",
        look: "primary",
        onClick: () => {
          const id = `new${String(++added)}`;
          const last = nth(doc.cards, doc.cards.length - 1);
          commit({
            ...doc,
            cards: [
              ...doc.cards,
              { id, title: `Card ${String(added)}`, x: last.x + 40, y: last.y + 140, count: 0 },
            ],
            links: [...doc.links, { from: last.id, to: id }],
          });
        },
      }),
    );
    card.mount(
      slider({
        id: "bend",
        panel: card,
        box: { x: 12, y: 54, w: width - 24, h: 28 },
        text: "Bend",
        min: -0.5,
        max: 0.5,
        step: 0.05,
        value: doc.bend,
        format: (value) => value.toFixed(2),
        onChange: (bend) => {
          commit({ ...doc, bend }, "bend");
        },
      }),
    );
    // The same value as a knob, and a round button that straightens it: the toolkit's behaviours with this page's own
    // drawing. The knob turns as a drag goes up or down, wherever it began; both answer keys and the mirror as the
    // stock controls do.
    const knob = { x: 40, y: 122, r: 22 };
    card.mount(
      ranged({
        id: "bend-knob",
        label: "Bend knob",
        value: doc.bend,
        min: -0.5,
        max: 0.5,
        step: 0.05,
        relative: true,
        cursor: "ns-resize",
        valueAt: (event) => -card.local(event).y / 100,
        onChange: (bend) => {
          commit({ ...doc, bend }, "bend");
        },
        draw: (ctx, state, view) => {
          const k = card.colors;
          ctx.beginPath();
          ctx.arc(knob.x, knob.y, knob.r, 0, Math.PI * 2);
          ctx.fillStyle = view.pressed ? k.border : k.panel;
          ctx.fill();
          ctx.lineWidth = view.focused ? 3 : 2;
          ctx.strokeStyle = k.accent;
          ctx.stroke();
          // The pointer sweeps 270 degrees, from bottom left at the minimum to bottom right at the maximum.
          const value = Math.PI * 0.75 + ((state.value + 0.5) / 1) * Math.PI * 1.5;
          ctx.beginPath();
          ctx.moveTo(knob.x + Math.cos(value) * 6, knob.y + Math.sin(value) * 6);
          ctx.lineTo(
            knob.x + Math.cos(value) * (knob.r - 4),
            knob.y + Math.sin(value) * (knob.r - 4),
          );
          ctx.lineCap = "round";
          ctx.lineWidth = 3;
          ctx.stroke();
        },
      }),
    );
    const round = { x: width - 40, y: 122, r: 18 };
    card.mount(
      pressable({
        id: "straighten",
        label: "Straighten",
        state: null,
        onPress: () => {
          commit({ ...doc, bend: 0 });
        },
        draw: (ctx, _s, view) => {
          const k = card.colors;
          ctx.beginPath();
          ctx.arc(round.x, round.y, round.r, 0, Math.PI * 2);
          ctx.fillStyle = view.pressed ? k.text : view.hovered ? k.accent : k.muted;
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(round.x - 8, round.y);
          ctx.lineTo(round.x + 8, round.y);
          ctx.stroke();
        },
      }),
    );
    return 158;
  },
  onMove: (x, y) => {
    commit({ ...doc, controls: { x, y } });
  },
});

function draw(doc: Doc): void {
  scene.replaceGroup("board", record(doc));
  bindActions(doc);
  // The controls card shows the document too: after an undo, its place and its slider's value.
  controls.moveTo(doc.controls.x, doc.controls.y);
  for (const id of ["bend", "bend-knob"]) {
    const h = controls.get<{ value: number }>(id);
    if (h && h.state.value !== doc.bend) {
      h.setState({ value: doc.bend });
    }
  }
  host.schedule();
}

const host = mountCanvas(canvas, {
  draw: ({ pixelRatio }) => {
    renderer.setView(viewport.device(pixelRatio), canvas.width, canvas.height);
    a11y.setView(viewport.matrix);
    renderer.render();
    if (cardCanvas.width !== canvas.width || cardCanvas.height !== canvas.height) {
      cardCanvas.width = canvas.width;
      cardCanvas.height = canvas.height;
    }
    layer.setView(viewport.matrix, viewport.device(pixelRatio));
  },
});

viewport.onChange(() => {
  host.schedule();
});

// The groups under a screen point, innermost first.
const groupsAt = (screen: Point): readonly string[] =>
  scene.hitTest(viewport.toWorld(screen), { tolerance: 3 / viewport.zoom })[0]?.groups ?? [];

const cardOf = (groups: readonly string[]): string | null => {
  const title = groups.find((text) => text.endsWith("/title"));
  return title ? title.slice("board/card:".length, -"/title".length) : null;
};

// A drag on a title bar moves its card, shown as it goes and committed once when it ends; anywhere else pans.
let dragging: { id: string; start: Doc } | null = null;

let pressed: string | null = null;

const gestures = new Gestures({
  press: (point) => {
    pressed = cardOf(groupsAt(point));
  },
  dragStart: () => {
    if (pressed) {
      dragging = { id: pressed, start: doc };
    }
  },
  drag: (event) => {
    if (dragging) {
      scene.replaceGroup(
        "board",
        record(
          moved(
            dragging.start,
            dragging.id,
            event.total.x / viewport.zoom,
            event.total.y / viewport.zoom,
          ),
        ),
      );
      host.schedule();
    } else {
      viewport.panBy(event.delta.x, event.delta.y);
    }
  },
  dragEnd: (event) => {
    if (dragging) {
      commit(
        moved(
          dragging.start,
          dragging.id,
          event.total.x / viewport.zoom,
          event.total.y / viewport.zoom,
        ),
      );
    }
    dragging = null;
  },
  cancel: () => {
    // A second finger or a lost pointer: the card goes back where it was, and nothing is committed.
    if (dragging) {
      draw(doc);
    }
    dragging = null;
  },
  tap: (point) => {
    actions.run(groupsAt(point));
  },
  pinch: ({ scale, center, pan }) => {
    viewport.zoomAt(scale, center);
    viewport.panBy(pan.x, pan.y);
  },
  hover: (point) => {
    const ids = groupsAt(point);
    canvas.style.cursor = cardOf(ids)
      ? "move"
      : ids.some((x) => actions.has(x))
        ? "pointer"
        : "grab";
  },
});

const wheelGesture = new WheelGesture();

bindGestures(canvas, gestures, {
  // Presses and hovers over the controls card go to it; the rest are the board's.
  above: layer,
  wheel: (input) => {
    if (
      layer.hits(input.point) &&
      layer.wheel({
        x: input.point.x,
        y: input.point.y,
        deltaX: input.deltaX,
        deltaY: input.deltaY,
        ctrlKey: input.ctrlKey,
        metaKey: input.metaKey,
      })
    ) {
      return;
    }
    if (wheelGesture.push(input) === "zoom") {
      viewport.zoomAt(wheelZoom(input.deltaY), input.point);
    } else {
      viewport.panBy(-input.deltaX, -input.deltaY);
    }
  },
});

window.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "z") {
    undo();
  }
  if (event.key === "Escape") {
    gestures.cancel();
  }
});

document.getElementById("undo")!.addEventListener("click", undo);

bindActions(doc);

// For the check script and for poking at it from the console.
const handle = {
  get doc(): Doc {
    return doc;
  },
  history,
  viewport,
  actions,
  layer,
  scene,
  controls,
};

declare global {
  interface Window {
    example: typeof handle;
  }
}

window.example = handle;
