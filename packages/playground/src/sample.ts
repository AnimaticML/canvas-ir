// What a sample on the board is, apart from the samples themselves, so the chart and embed samples can name it.
import type { LiveTextOptions } from "@canvas-ir/text";
import type { ComponentHandle, ComponentSpec, RecordingContext } from "canvas-ir";

export const D3_SAMPLE = "D3 chart";

export const CHART_JS_SAMPLE = "Chart.js chart";

export const EMBED_SAMPLE = "HTML and 3D";

/**
 * Text the playground lays out again whenever an obstacle moves. Its block group
 * `id` goes inside the group `parent`, which also holds the container's outline,
 * so dragging the parent moves the container too.
 */
export type LiveSpec = LiveTextOptions & { readonly parent: string };

/** What the controls sample changes on the board. */
export interface ControlHooks {
  setMargin(px: number): void;
  setSize(px: number): void;
  openLink(href: string): void;
  get<S>(id: string): ComponentHandle<S> | undefined;
}

/** What a drawn sample leaves to the board: text to keep laid out, and components to mount. */
export interface Drawn {
  readonly live?: readonly LiveSpec[];
  // biome-ignore lint: components of any state
  readonly components?: readonly ComponentSpec<any>[];
}

/** Something to put on the board: SVG markup drawn through canvg, or a function drawing on the recorder. */
export type Sample =
  | { readonly name: string; readonly svg: string; readonly at: { x: number; y: number } }
  | {
      readonly name: string;
      readonly draw: (ctx: RecordingContext, hooks: ControlHooks) => Drawn | void;
    };
