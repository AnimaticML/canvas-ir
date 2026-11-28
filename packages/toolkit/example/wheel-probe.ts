// The browser side of the wheel check: real WheelEvents, as each engine makes them, through the wheel classifier and
// the gesture that routes a burst to pan or zoom. Bundled and imported into a blank page by check-wheel.ts.
import { WheelGesture, classifyWheel } from "../src/wheel";
import type { WheelDelta, WheelSource } from "../src/wheel";

export interface WheelCase {
  readonly name: string;
  readonly samples: readonly WheelDelta[];
  readonly source: WheelSource;
}

/** The deltas the engine reports for wheel events made from `samples`. */
const observe = (target: HTMLElement, samples: readonly WheelDelta[]): WheelDelta[] => {
  const observed: WheelDelta[] = [];
  const record = ({ deltaX, deltaY }: WheelEvent) => observed.push({ deltaX, deltaY });
  target.addEventListener("wheel", record);
  for (const delta of samples) {
    target.dispatchEvent(new WheelEvent("wheel", delta));
  }
  target.removeEventListener("wheel", record);
  return observed;
};

// Each event: deltaX, deltaY, its time, and whether Control was held.
const BURST = [
  [0, 120, 0, 0],
  [0, 240, 10, 0],
  [0, 120, 20, 0],
  [0, 120, 130, 0],
  [2, 15, 140, 0],
  [0, 23, 150, 0],
  [2, 15, 260, 0],
  [0, 120, 270, 0],
  [0, 11, 275, 0],
  [0, 11, 280, 1],
  [0, 12, 290, 1],
  [0, 17, 295, 0],
  [0, 240, 405, 0],
] as const;

const BURST_ACTIONS = "pan pan pan zoom zoom zoom pan pan pan zoom zoom pan zoom";

/** What the gesture makes of a run of mouse notches and trackpad deltas, as the engine reports them. */
const burstActions = (): string => {
  const gesture = new WheelGesture();
  return BURST.map(([deltaX, deltaY, timeStamp, ctrl]) => {
    const event = new WheelEvent("wheel", { deltaX, deltaY, ctrlKey: ctrl === 1 });
    return gesture.push({
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      ctrlKey: event.ctrlKey,
      timeStamp,
    });
  }).join(" ");
};

/** Notches far apart: each pans until the wheel is learned to be a mouse. */
const isolatedNotches = (): string => {
  const gesture = new WheelGesture();
  return [0, 110, 220, 330]
    .map((timeStamp) => gesture.push({ deltaX: 0, deltaY: -120, ctrlKey: false, timeStamp }))
    .join(" ");
};

/** Every way the engine's wheel events are not read as expected; none when all are. */
export const probeWheel = (cases: readonly WheelCase[]): string[] => {
  const target = document.body;
  const errors = cases.flatMap(({ name, samples, source }) => {
    const actual = classifyWheel(observe(target, samples));
    return actual === source ? [] : [`${name}: expected ${source}, got ${actual}`];
  });
  const burst = burstActions();
  if (burst !== BURST_ACTIONS) {
    errors.push(`burst actions: ${burst}`);
  }
  const single = isolatedNotches();
  if (single !== "pan pan pan zoom") {
    errors.push(`isolated notches: ${single}`);
  }
  return errors;
};
