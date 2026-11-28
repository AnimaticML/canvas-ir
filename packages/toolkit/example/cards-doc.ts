// The cards example's document, a plain object the page keeps with its own undo, and how it is drawn: cards with a
// title bar and a button, and an arrow along each link that holds on to the cards it joins.
import { RecordingContext } from "canvas-ir";
import type { IRDocument, Point, Rect } from "canvas-ir";
import { drawArrow, route } from "@canvas-ir/toolkit";

export interface Card {
  readonly id: string;
  readonly title: string;
  readonly x: number;
  readonly y: number;
  readonly count: number;
}

export interface Doc {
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

export const FIRST_DOC: Doc = {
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

/** The document with one card moved by `delta`. */
export const moved = (doc: Doc, id: string, delta: Point): Doc => ({
  ...doc,
  cards: doc.cards.map((card) =>
    card.id === id ? { ...card, x: card.x + delta.x, y: card.y + delta.y } : card,
  ),
});

const recordLink = (ctx: RecordingContext, ends: readonly [Card, Card], bend: number): void => {
  const [from, to] = ends;
  ctx.beginGroup({
    id: `link:${from.id}-${to.id}`,
    meta: { role: "img", label: `${from.title} leads to ${to.title}` },
  });
  // Each end holds on to its card, so the arrow follows a card as it is dragged, edge to edge.
  const connector = {
    kind: "arrow",
    from: { key: from.id, x: from.x, y: from.y },
    to: { key: to.id, x: to.x, y: to.y },
    bend,
    color: "#7a8aa0",
    seed: 7,
  } as const;
  const boxOf = (key: string): Rect | null => {
    const card = key === from.id ? from : to;
    return { x: card.x, y: card.y, width: WIDTH, height: HEIGHT };
  };
  drawArrow(ctx, route(connector, boxOf), connector);
  ctx.endGroup();
};

const recordTitle = (ctx: RecordingContext, card: Card): void => {
  ctx.beginGroup({ id: `card:${card.id}/title`, meta: { label: `Move ${card.title}` } });
  ctx.beginPath();
  ctx.roundRect(card.x, card.y, WIDTH, BAR, [10, 10, 0, 0]);
  ctx.fillStyle = "#ece9e1";
  ctx.fill();
  ctx.fillStyle = "#2a2c2a";
  ctx.font = "600 13px system-ui, sans-serif";
  ctx.fillText(card.title, card.x + 12, card.y + 19);
  ctx.endGroup();
};

const recordButton = (ctx: RecordingContext, card: Card): void => {
  ctx.beginGroup({
    id: `card:${card.id}/add`,
    meta: { role: "button", label: `Press ${card.title}` },
  });
  ctx.beginPath();
  ctx.roundRect(card.x + 12, card.y + HEIGHT - 36, 72, 26, 6);
  ctx.fillStyle = "#1b5293";
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.fillText("Press", card.x + 30, card.y + HEIGHT - 18);
  ctx.endGroup();
};

const recordCard = (ctx: RecordingContext, card: Card): void => {
  ctx.beginGroup({ id: `card:${card.id}`, meta: { role: "region", label: `${card.title} card` } });
  ctx.beginPath();
  ctx.roundRect(card.x, card.y, WIDTH, HEIGHT, 10);
  ctx.fillStyle = "#fffdf8";
  ctx.fill();
  ctx.strokeStyle = "#9a9d97";
  ctx.lineWidth = 1;
  ctx.stroke();
  recordTitle(ctx, card);
  ctx.fillStyle = "#4a4d4a";
  ctx.font = "13px system-ui, sans-serif";
  ctx.fillText(`Pressed ${String(card.count)} times`, card.x + 12, card.y + BAR + 28);
  recordButton(ctx, card);
  ctx.endGroup();
};

/** Everything under one "board" group, recorded again when the document changes. The view never re-records. */
export const record = (doc: Doc): IRDocument => {
  const ctx = new RecordingContext();
  ctx.beginGroup({ id: "board" });
  const byId = new Map(doc.cards.map((card) => [card.id, card]));
  for (const link of doc.links) {
    const from = byId.get(link.from);
    const to = byId.get(link.to);
    if (from && to) {
      recordLink(ctx, [from, to], doc.bend);
    }
  }
  for (const card of doc.cards) {
    recordCard(ctx, card);
  }
  ctx.endGroup();
  return ctx.getDocument();
};

/** The card whose title bar is among the groups under a point, if any. */
export const cardOf = (groups: readonly string[]): string | null => {
  const title = groups.find((text) => text.endsWith("/title"));
  return title ? title.slice("board/card:".length, -"/title".length) : null;
};
