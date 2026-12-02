// A line for the details panel on the face: whether it is tracked (or why not), and a few of its weights.
import type { FaceState } from "@canvas-ir/motion";
import type { FaceRig } from "./face-rig";
import { FACE_ON } from "./face-tracker";
import type { FaceStatus } from "./face-tracker";

const two = (value: number): string => value.toFixed(2);

const WHY: Record<Exclude<FaceStatus, "tracking">, (size: number) => string> = {
  small: (size) =>
    `too small to track (${String(Math.round(size))} px ear to ear, needs ${String(FACE_ON)}): come closer`,
  lost: () => "big enough, but not found: face the camera",
  "no body": () => "waiting for the head to be seen",
};

/** What the character shown has of a face (face-rig.ts), or that it has none. */
export const characterFaceNote = (rig: FaceRig | null): string =>
  `<p>Character's face: ${rig ? rig.describe() : "none (no shapes named as ARKit's, no jaw or eye bones)"}</p>`;

/** The face's line, live: its status from the tracker, and the solved face when there is one. */
export const faceNote = (status: FaceStatus, size: number, face: FaceState | undefined): string => {
  if (status !== "tracking" || !face) {
    return `<p>Face: ${status === "tracking" ? "found" : WHY[status](size)}</p>`;
  }
  const { weights } = face;
  return (
    `<p>Face: tracked, ${String(Math.round(size))} px ear to ear<br>` +
    `jaw open ${two(weights.jawOpen)}, blink ${two(weights.eyeBlinkLeft)} / ${two(weights.eyeBlinkRight)}, ` +
    `smile ${two(weights.mouthSmileLeft)} / ${two(weights.mouthSmileRight)}, brows up ${two(weights.browInnerUp)}</p>`
  );
};
