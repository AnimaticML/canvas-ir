// A small board built only from public imports: cards with title bars to drag, a button on each, connectors between
// them, and a card of controls over the board, panned and zoomed by mouse, wheel, trackpad or two fingers, with the
// accessibility mirror reading and pressing the same buttons. Its document is a plain object with its own undo: the
// toolkit decides what the pointers did and draws its parts, and this page decides what that means and keeps it.
import { AccessibilityLayer, Renderer, Scene } from "canvas-ir";
import type { Point } from "canvas-ir";
import {
  Actions,
  CardLayer,
  Gestures,
  Viewport,
  WheelGesture,
  bindGestures,
  bindTheme,
  systemTheme,
  mountCanvas,
  wheelZoom,
} from "@canvas-ir/toolkit";
import { buildControls } from "./cards-controls";
import { FIRST_DOC, cardOf, moved, record } from "./cards-doc";
import type { Doc } from "./cards-doc";
import { present } from "../src/nth";

// The application's document and its history: the toolkit never sees either.
let doc: Doc = FIRST_DOC;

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

const stage = present(document.getElementById("stage"));

const canvas = document.getElementById("board") as HTMLCanvasElement;

const cardCanvas = document.getElementById("cards") as HTMLCanvasElement;

// Recorded through replaceGroup from the start, so the ids are the same ("board/card:…") before and after a change.
const scene = new Scene({ version: 1, ops: [] });

scene.replaceGroup("board", record(doc));

const theme = systemTheme();

bindTheme(document.documentElement, theme);

const renderer = new Renderer(scene, present(canvas.getContext("2d")));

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
  theme,
  onCursor: (cursor) => (canvas.style.cursor = cursor ?? ""),
  onFocus: () => {},
});

const controls = layer.card({
  id: "controls",
  title: "Controls",
  x: doc.controls.x,
  y: doc.controls.y,
  width: 220,
  build: (card, width) =>
    buildControls(card, width, {
      doc: () => doc,
      commit,
    }),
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

// A drag on a title bar moves its card, shown as it goes and committed once when it ends; anywhere else pans.
let dragging: { id: string; start: Doc } | null = null;

/** A distance on screen, on the board. */
const inWorld = (distance: Point): Point => ({
  x: distance.x / viewport.zoom,
  y: distance.y / viewport.zoom,
});

/** The cursor over what is under a point: a title bar moves its card, a button presses, anything else pans. */
const cursorAt = (ids: readonly string[]): string => {
  if (cardOf(ids)) {
    return "move";
  }
  return ids.some((id) => actions.has(id)) ? "pointer" : "grab";
};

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
      scene.replaceGroup("board", record(moved(dragging.start, dragging.id, inWorld(event.total))));
      host.schedule();
    } else {
      viewport.panBy(event.delta.x, event.delta.y);
    }
  },
  dragEnd: (event) => {
    if (dragging) {
      commit(moved(dragging.start, dragging.id, inWorld(event.total)));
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
    canvas.style.cursor = cursorAt(ids);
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

present(document.getElementById("undo")).addEventListener("click", undo);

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
