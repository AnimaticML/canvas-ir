// A board from the toolkit with a document of its own. The board picks, outlines, drags with snapping, lassos, draws
// with the tools, keeps arrows on what they join, pans and zooms; this page keeps what is on it as a list of documents,
// one per drawing, and an undo history of those lists. Each change the board reports is committed here; undo loads the
// last list back onto the board.
import type { IRDocument } from "canvas-ir";
import {
  Board,
  CardLayer,
  ImageRegistry,
  TextSink,
  boardPanels,
  bindTheme,
  fixedTheme,
  systemTheme,
  snapControls,
  snapSettings,
} from "@canvas-ir/toolkit";
import type { Connector } from "@canvas-ir/toolkit";
import { present } from "../src/nth";

const stage = present(document.getElementById("stage"));

const canvas = document.getElementById("board") as HTMLCanvasElement;

// Typing goes through this page's own hidden textarea, and the colors are this page's: the cards and the board take
// both from here rather than from the page's CSS and a textarea of the toolkit's.
const text = new TextSink(stage);

// Images by key: recorded as the key, drawn from it, loaded once.
const images = new ImageRegistry();

const theme = new URLSearchParams(location.search).has("fixed-theme")
  ? fixedTheme({ accent: "#0d9488", hover: "#764500" })
  : systemTheme();

const offTheme = bindTheme(document.documentElement, theme);

const cards = new CardLayer(document.getElementById("cards") as HTMLCanvasElement, stage, {
  recorder: {},
  text,
  theme,
  onCursor: (cursor) => {
    if (board.pointerOverCards) {
      canvas.style.cursor = cursor ?? "default";
    }
  },
  onFocus: () => {
    board.keysToCardsLayer();
  },
});

// The application's document and its history: what is on the board, as the board's own documents.
let doc: IRDocument[] = [];

const history: IRDocument[][] = [];

const changes: string[] = [];

const commit = (kind: string): void => {
  history.push(doc);
  doc = board.documents();
  changes.push(kind);
};

const undo = (): void => {
  const was = history.pop();
  if (!was) {
    return;
  }
  doc = was;
  board.load(doc);
};

// What the snapping controls in the inspector set, and the board reads.
const snap = snapControls();

const board: Board = new Board({
  stage,
  canvas,
  overlay: document.getElementById("overlay") as HTMLCanvasElement,
  cards,
  theme,
  recorder: { describeImage: images.describe },
  renderer: () => ({ images: images.resolve }),
  snap: () => snapSettings(snap),
  hooks: {
    changed: ({ kind }) => {
      commit(kind);
    },
  },
});

// A few shapes and arrows to start with: drawn on the board, then taken as the first document.
interface Shape {
  readonly x: number;
  readonly y: number;
  readonly fill: string;
  readonly round?: boolean;
}

const shape = (id: string, { x, y, fill, round = false }: Shape) => {
  board.drawGroup(id, (ctx) => {
    ctx.beginPath();
    if (round) {
      ctx.ellipse(x + 70, y + 45, 70, 45, 0, 0, Math.PI * 2);
    } else {
      ctx.roundRect(x, y, 140, 90, 12);
    }
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = "#1f2937";
    ctx.lineWidth = 2;
    ctx.stroke();
  });
};

shape("idea", { x: 80, y: 80, fill: "#fde68a" });

shape("sketch", { x: 360, y: 40, fill: "#bfdbfe" });

shape("shot", { x: 360, y: 240, fill: "#bbf7d0", round: true });

// A picture loaded by URL: once it is here it goes on the board, drawn by its key, and is saved and undone like any drawing.
const PIN = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="26" r="20" fill="#e11d48"/><path d="M32 62 18 38h28z" fill="#e11d48"/><circle cx="32" cy="26" r="8" fill="#fff"/></svg>')}`;

void images.load("pin", PIN).then(() => {
  board.drawGroup("pin", (ctx) =>
    images.draw(ctx, { key: "pin" }, { x: 120, y: 230, width: 64, height: 64 }),
  );
  commit("drawn");
});

/** An arrow from one shape to another, by their groups. */
const arrow = (id: string, ends: { from: string; to: string }, more: Partial<Connector> = {}) => {
  board.drawConnector(id, {
    kind: "arrow",
    from: { key: `board:${ends.from}`, x: 0, y: 0 },
    to: { key: `board:${ends.to}`, x: 0, y: 0 },
    bend: 0.15,
    color: "#475569",
    seed: id.length * 97,
    ...more,
  });
};

// One hand-drawn, one clean: dashed, in right angles, with a dot for a tail and a label on the line.
arrow("idea-sketch", { from: "idea", to: "sketch" });

arrow(
  "idea-shot",
  { from: "idea", to: "shot" },
  {
    word: "draft",
    style: { look: "clean", path: "elbow", dash: [6, 4], head: "filled", tail: "dot" },
  },
);

doc = board.documents();

board.adoptConnectors();

board.setView({ a: 1, b: 0, c: 0, d: 1, e: 700, f: 20 });

// The toolkit's toolbar and inspector, with this page's undo among the toolbar's actions.
const panels = boardPanels(board, cards, {
  x: -660,
  y: 0,
  snap,
  height: 560,
  actions: [{ text: "Undo", look: "primary", onClick: undo }],
});

const onKey = (event: KeyboardEvent): void => {
  if ((event.ctrlKey || event.metaKey) && event.key === "z") {
    undo();
  }
};

window.addEventListener("keydown", onKey);

// Taking the board off the page, as an application does when it leaves this view: what the page gave the board and
// the cards (the text input) it disposes itself.
const dispose = (): void => {
  window.removeEventListener("keydown", onKey);
  offTheme();
  panels.feed.detach(panels.toolbar);
  panels.feed.detach(panels.inspector);
  board.dispose();
  cards.dispose();
  text.dispose();
};

const handle = {
  board,
  cards,
  panels,
  text,
  history,
  changes,
  dispose,
  get doc(): IRDocument[] {
    return doc;
  },
};

declare global {
  interface Window {
    boardExample: typeof handle;
  }
}

window.boardExample = handle;
