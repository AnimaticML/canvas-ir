// Which way is up for the camera, from the phone's motion sensor: its orientation's tilts (beta, gamma) say where
// gravity is in the phone's frame, and the screen's turn and which camera is used say how that frame sits in the
// image's (x right, y down, z ahead). The solver then lays the body level however the phone leans on its stand
// (level.ts in packages/motion). A laptop's webcam has no sensor: nothing is known, and the body is taken as level.
import type { Vec3 } from "@canvas-ir/motion";

/** How much each reading counts, as the tilt is smoothed over the last second or so. */
const SMOOTH = 0.1;

const DEG = Math.PI / 180;

/** Up in the phone's frame (x right, y toward its top, z out of the screen), from its tilts front-back and sideways. */
const upInPhone = (beta: number, gamma: number): Vec3 => ({
  x: -Math.cos(beta * DEG) * Math.sin(gamma * DEG),
  y: Math.sin(beta * DEG),
  z: Math.cos(beta * DEG) * Math.cos(gamma * DEG),
});

/** Up in the image's frame: the phone's frame turned with the screen, then as the camera faces. */
const upInImage = (upward: Vec3, turn: number, facing: "user" | "environment"): Vec3 => {
  const [cos, sin] = [Math.cos(turn * DEG), Math.sin(turn * DEG)];
  const across = upward.x * cos - upward.y * sin;
  const along = upward.x * sin + upward.y * cos;
  // The back camera looks out of the phone's back; the front one at the person, its image as it sees them.
  return facing === "environment"
    ? { x: across, y: -along, z: -upward.z }
    : { x: -across, y: -along, z: upward.z };
};

const screenTurn = (): number => {
  try {
    return screen.orientation.angle;
  } catch {
    return 0;
  }
};

/** The permission iOS asks for before it gives the sensor, asked within the tap that opens the camera. */
const askPermission = (): void => {
  const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> })
    .requestPermission;
  if (typeof ask === "function") {
    ask().catch(() => {
      // Refused: the body is taken as level.
    });
  }
};

export class Tilt {
  private smoothed: Vec3 | null = null;

  private facing: "user" | "environment" = "user";

  private listening = false;

  /** Starts reading the sensor for the camera facing this way; call within the tap that opens the camera. */
  start(facing: "user" | "environment"): void {
    this.facing = facing;
    this.smoothed = null;
    if (this.listening || typeof DeviceOrientationEvent === "undefined") {
      return;
    }
    this.listening = true;
    askPermission();
    window.addEventListener("deviceorientation", (event) => {
      this.read(event.beta, event.gamma);
    });
  }

  private read(beta: number | null, gamma: number | null): void {
    if (beta === null || gamma === null) {
      return;
    }
    const now = upInImage(upInPhone(beta, gamma), screenTurn(), this.facing);
    const last = this.smoothed ?? now;
    this.smoothed = {
      x: last.x + (now.x - last.x) * SMOOTH,
      y: last.y + (now.y - last.y) * SMOOTH,
      z: last.z + (now.z - last.z) * SMOOTH,
    };
  }

  /** Up in the image's frame, once the sensor has said. */
  get up(): Vec3 | undefined {
    return this.smoothed ?? undefined;
  }
}
