// The cards example's controls card: a stock button and slider, and a knob and a round button that are this page's
// own drawing on the toolkit's behaviours. Each calls back into the page, which commits.
import type { RecordingContext } from "canvas-ir";
import { button, pressable, ranged, slider } from "@canvas-ir/toolkit";
import type { Card } from "@canvas-ir/toolkit";
import type { Doc } from "./cards-doc";
import { nth } from "../src/nth";

/** What the controls need from the page: its document now, and committing a new one. */
export interface ControlsPage {
  readonly doc: () => Doc;
  /** `kind` names a run of changes kept as one step to undo. */
  readonly commit: (next: Doc, kind?: string) => void;
}

const BEND = { min: -0.5, max: 0.5, step: 0.05 } as const;

let added = 0;

const addButton = (card: Card, width: number, page: ControlsPage) =>
  button({
    id: "add",
    panel: card,
    box: { x: 12, y: 12, w: width - 24, h: 30 },
    text: "Add a card",
    look: "primary",
    onClick: () => {
      const doc = page.doc();
      const id = `new${String(++added)}`;
      const last = nth(doc.cards, doc.cards.length - 1);
      const title = `Card ${String(added)}`;
      page.commit({
        ...doc,
        cards: [...doc.cards, { id, title, x: last.x + 40, y: last.y + 140, count: 0 }],
        links: [...doc.links, { from: last.id, to: id }],
      });
    },
  });

const bendSlider = (card: Card, width: number, page: ControlsPage) =>
  slider({
    id: "bend",
    panel: card,
    box: { x: 12, y: 54, w: width - 24, h: 28 },
    text: "Bend",
    ...BEND,
    value: page.doc().bend,
    format: (value) => value.toFixed(2),
    onChange: (bend) => {
      page.commit({ ...page.doc(), bend }, "bend");
    },
  });

const KNOB = { x: 40, y: 122, r: 22 };

interface Look {
  readonly pressed: boolean;
  readonly focused: boolean;
  readonly hovered: boolean;
}

const drawKnob = (ctx: RecordingContext, card: Card, at: { value: number; view: Look }) => {
  const colors = card.colors;
  ctx.beginPath();
  ctx.arc(KNOB.x, KNOB.y, KNOB.r, 0, Math.PI * 2);
  ctx.fillStyle = at.view.pressed ? colors.border : colors.panel;
  ctx.fill();
  ctx.lineWidth = at.view.focused ? 3 : 2;
  ctx.strokeStyle = colors.accent;
  ctx.stroke();
  // The pointer sweeps 270 degrees, from bottom left at the minimum to bottom right at the maximum.
  const angle = Math.PI * 0.75 + (at.value + 0.5) * Math.PI * 1.5;
  ctx.beginPath();
  ctx.moveTo(KNOB.x + Math.cos(angle) * 6, KNOB.y + Math.sin(angle) * 6);
  ctx.lineTo(KNOB.x + Math.cos(angle) * (KNOB.r - 4), KNOB.y + Math.sin(angle) * (KNOB.r - 4));
  ctx.lineCap = "round";
  ctx.lineWidth = 3;
  ctx.stroke();
};

// The same value as a knob: it turns as a drag goes up or down, wherever it began, and answers keys and the mirror as
// the stock controls do.
const bendKnob = (card: Card, page: ControlsPage) =>
  ranged({
    id: "bend-knob",
    label: "Bend knob",
    value: page.doc().bend,
    ...BEND,
    relative: true,
    cursor: "ns-resize",
    valueAt: (event) => -card.local(event).y / 100,
    onChange: (bend) => {
      page.commit({ ...page.doc(), bend }, "bend");
    },
    draw: (ctx, state, view) => {
      drawKnob(ctx, card, { value: state.value, view });
    },
  });

const roundFill = (card: Card, view: Look): string => {
  if (view.pressed) {
    return card.colors.text;
  }
  return view.hovered ? card.colors.accent : card.colors.muted;
};

/** A round button that straightens the connectors. */
const straighten = (card: Card, width: number, page: ControlsPage) => {
  const round = { x: width - 40, y: 122, r: 18 };
  return pressable({
    id: "straighten",
    label: "Straighten",
    state: null,
    onPress: () => {
      page.commit({ ...page.doc(), bend: 0 });
    },
    draw: (ctx, _state, view) => {
      ctx.beginPath();
      ctx.arc(round.x, round.y, round.r, 0, Math.PI * 2);
      ctx.fillStyle = roundFill(card, view);
      ctx.fill();
      ctx.strokeStyle = card.colors.panel;
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(round.x - 8, round.y);
      ctx.lineTo(round.x + 8, round.y);
      ctx.stroke();
    },
  });
};

/** Mounts the controls on the card; gives the content's height. */
export const buildControls = (card: Card, width: number, page: ControlsPage): number => {
  card.mount(addButton(card, width, page));
  card.mount(bendSlider(card, width, page));
  card.mount(bendKnob(card, page));
  card.mount(straighten(card, width, page));
  return 158;
};
