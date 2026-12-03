import { Canvg } from "canvg";
import type { RecordingContext } from "canvas-ir";
import type { Sample } from "./sample";

export async function recordSvgSample(
  recorder: RecordingContext,
  sample: Extract<Sample, { svg: string }>,
): Promise<void> {
  const renderer = Canvg.fromString(recorder as unknown as CanvasRenderingContext2D, sample.svg, {
    ignoreDimensions: true,
    ignoreClear: true,
    ignoreMouse: true,
    ignoreAnimation: true,
    offsetX: sample.at.x,
    offsetY: sample.at.y,
  });
  await renderer.render();
}
