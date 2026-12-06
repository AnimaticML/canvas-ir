// The room's status, as words: how far the cameras' calibration has come, and how steady it has been.
import type { ViewsStatus } from "./room-views";

/** Where the calibration in use came from, when not found here just now. */
const keptNote = (views: ViewsStatus): string => {
  if (views.shared) {
    return " (calibrated by the other camera)";
  }
  return views.restored ? " (as calibrated last time)" : "";
};

/** The status once the cameras give depth together: how far apart, how steady the body, and the fields of view. */
export const depthNote = (views: ViewsStatus): string => {
  const rig = views.rig;
  if (!rig) {
    return "";
  }
  const steady = `limbs steady to ${(rig.stretch * 100).toFixed(0)}%`;
  const delay =
    Math.abs(views.offset) >= 10
      ? `, ${String(Math.round(views.offset))} ms between their frames`
      : "";
  const which = views.cameras > 2 ? `${String(views.cameras)} cameras` : "both cameras";
  const kept = keptNote(views);
  const apart = `; depth from ${which}${kept}, ${rig.baseline.toFixed(2)} m apart${delay}, ${steady}`;
  if (views.fitted) {
    return `${apart}, fields of view fitted`;
  }
  return views.next ? `${apart}; to fit the fields of view, ${views.next.text}` : apart;
};

/** How often the calibration was dropped or replaced, to tell an unsteady one from a steady one; empty while never. */
export const changesNote = (views: ViewsStatus): string => {
  const parts = [
    views.dropped
      ? `redone ${String(views.dropped)}× (last: ${views.why === "moved" ? "views stopped agreeing" : "picked someone else"})`
      : "",
    views.replaced ? `replaced ${String(views.replaced)}×` : "",
    views.replacing ? "finding a new one meanwhile" : "",
  ].filter(Boolean);
  return parts.length ? ` [calibration ${parts.join(", ")}]` : "";
};

/** The status while the cameras calibrate: how far along, and what to do next. */
export const calibratingNote = (views: ViewsStatus): string => {
  const why = views.moved ? "a camera moved, calibrating again" : "calibrating the cameras";
  const count = `${String(Math.min(views.moments, 40))} of 40`;
  return `; ${why}, ${count}: ${views.next ? `now ${views.next.text}` : "keep moving"}`;
};
