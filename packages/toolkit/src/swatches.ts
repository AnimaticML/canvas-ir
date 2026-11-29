// A row of color swatches to pick from.
import type { ComponentSpec, RecordingContext } from "canvas-ir";
import { nth } from "./nth";
import { hitArea } from "./surface";
import type { Box, Surface } from "./surface";
import { FONT } from "./theme";
import type { Palette } from "./theme";

export interface SwatchesOptions {
  id: string;
  panel: Surface;
  box: Box;
  text: string;
  colors: readonly string[];
  value: string;
  onChange: (color: string) => void;
}

const SWATCH = 18;

const SWATCH_GAP = 5;

/** Where the `i`th swatch's top left corner is. */
const cellOf = (box: Box, i: number) => ({
  x: box.x + 64 + i * (SWATCH + SWATCH_GAP),
  y: box.y + (box.h - SWATCH) / 2,
});

/** One swatch; the picked one is ringed in the accent. */
const drawSwatch = (
  ctx: RecordingContext,
  at: { x: number; y: number },
  look: { color: string; picked: boolean; k: Palette },
) => {
  ctx.beginPath();
  ctx.roundRect(at.x, at.y, SWATCH, SWATCH, 4);
  ctx.fillStyle = look.color;
  ctx.fill();
  ctx.lineWidth = look.picked ? 2 : 1;
  ctx.strokeStyle = look.picked ? look.k.accent : look.k.border;
  if (look.picked) {
    ctx.beginPath();
    ctx.roundRect(at.x - 2.5, at.y - 2.5, SWATCH + 5, SWATCH + 5, 6);
  }
  ctx.stroke();
};

/** A row of color swatches to pick from. */
export const swatches = (options: SwatchesOptions): ComponentSpec<{ value: string }> => ({
  id: options.id,
  state: { value: options.value },
  meta: (state) => ({ role: "radiogroup", label: options.text, value: state.value }),
  cursor: "pointer",
  draw: (ctx, state) => {
    const k = options.panel.colors;
    const { box } = options;
    hitArea(ctx, box, k.panel);
    ctx.font = `13px ${FONT}`;
    ctx.textBaseline = "middle";
    ctx.fillStyle = k.text;
    ctx.fillText(options.text, box.x, box.y + box.h / 2 + 0.5);
    options.colors.forEach((color, i) => {
      drawSwatch(ctx, cellOf(box, i), { color, picked: color === state.value, k });
    });
  },
  on: {
    click: (event, self) => {
      event.stopPropagation();
      const { x } = options.panel.local(event);
      const i = options.colors.findIndex((_unused, i) => {
        const cell = cellOf(options.box, i);
        return x >= cell.x - SWATCH_GAP / 2 && x < cell.x + SWATCH + SWATCH_GAP / 2;
      });
      if (i < 0) {
        return;
      }
      self.setState({ value: nth(options.colors, i) });
      options.onChange(nth(options.colors, i));
    },
  },
});
