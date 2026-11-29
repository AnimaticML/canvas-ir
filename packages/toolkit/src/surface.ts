// Where widgets live: a surface that mounts components and says where its content is, and a widget's box on it.
import type { ComponentHandle, ComponentSpec, RecordingContext, RouterEvent } from "canvas-ir";
import type { TextInput } from "./text-input";
import type { Palette } from "./theme";

/**
 * Where widgets live: a card on the board, or anything else that mounts
 * components and can say where its content is. Widgets draw in the surface's
 * content coordinates.
 */
export interface Surface {
  readonly colors: Palette;
  /** Where its fields take typing from; the shared `textSink()` when not given. */
  readonly text?: TextInput;
  /** Mounts a widget; ids are unique within the surface. */
  mount<S>(spec: ComponentSpec<S>): ComponentHandle<S>;
  get<S>(id: string): ComponentHandle<S> | undefined;
  /** Clears the surface and builds its widgets again. */
  rebuild(): void;
  /** Where an event happened, in content coordinates. */
  local(e: RouterEvent): { x: number; y: number };
  /** Where a point in the content is on the page, for the text sink. */
  toPage(x: number, y: number): { x: number; y: number };
}

/** A widget's place on its surface. */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

/** Fills a widget's box, so all of it takes the pointer. */
export const hitArea = (ctx: RecordingContext, box: Box, fill: string): void => {
  ctx.fillStyle = fill;
  ctx.fillRect(box.x, box.y, box.w, box.h);
};

/** A rounded box inset by half a pixel, so its outline is crisp; the path is left open to fill and stroke. */
export const roundBox = (ctx: RecordingContext, box: Box, radius = 6): void => {
  ctx.beginPath();
  ctx.roundRect(box.x + 0.5, box.y + 0.5, box.w - 1, box.h - 1, radius);
};

/** Static drawing: a heading, a hint, a rule. It takes no events. */
export const label = (id: string, draw: (c: RecordingContext) => void): ComponentSpec<null> => ({
  id,
  state: null,
  draw: (ctx) => {
    draw(ctx);
  },
});
