// What this device keeps between visits to a room, in its own storage: its camera's name in rooms, so other cameras
// know it again, and each calibration it made with another camera, so joining the same room with cameras that haven't
// moved gives depth at once. A calibration that no longer fits what the cameras see is dropped as when a camera moves.
import type { CameraRig } from "@canvas-ir/motion";

const NAME = "canvasIrCameraName";

const rigKey = (room: string, peer: string): string => `canvasIrRig/${room}/${peer}`;

const read = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage is off or full: nothing is kept, and the cameras calibrate again next time.
  }
};

/** This device's camera name in rooms: the same each visit, where storage allows. */
export const cameraName = (): string => {
  const kept = read(NAME);
  if (kept) {
    return kept;
  }
  const made = `camera-${Math.random().toString(36).slice(2, 6)}`;
  write(NAME, made);
  return made;
};

const isNumbers = (value: unknown, count: number): boolean =>
  Array.isArray(value) && value.length === count && value.every((each) => typeof each === "number");

const isVec = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  ["x", "y", "z"].every((axis) => typeof (value as Record<string, unknown>)[axis] === "number");

const isFocal = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  ["a", "b"].every((camera) => typeof (value as Record<string, unknown>)[camera] === "number");

const isTurn = (rows: unknown): boolean =>
  Array.isArray(rows) && rows.length === 3 && rows.every((row) => isNumbers(row, 3));

/** Whether what was read is a rig as kept. */
const isRig = (value: unknown): value is CameraRig => {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const rig = value as { pair?: { rotation?: unknown; translation?: unknown }; focal?: unknown };
  return isTurn(rig.pair?.rotation) && isVec(rig.pair?.translation) && isFocal(rig.focal);
};

/** The calibration kept with another camera in a room, if any. */
export const savedRig = (room: string, peer: string): CameraRig | null => {
  try {
    const value: unknown = JSON.parse(read(rigKey(room, peer)) ?? "null");
    return isRig(value) ? value : null;
  } catch {
    return null;
  }
};

/** Keeps the calibration with another camera in a room; null forgets it. */
export const saveRig = (room: string, peer: string, rig: CameraRig | null): void => {
  if (rig) {
    write(rigKey(room, peer), JSON.stringify(rig));
  } else {
    try {
      localStorage.removeItem(rigKey(room, peer));
    } catch {
      // Nothing to forget.
    }
  }
};
