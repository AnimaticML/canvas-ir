// The face of the person being tracked, from the same camera image as their body. MediaPipe's face landmarker needs a
// face of some size: in a whole-body shot the face is small, so it is run on a square cut around the head (where the
// body tracker put it), scaled up, and only while the face is big enough for its expressions to be trusted. Whatever it
// finds is put back in the whole image's terms (face.ts in packages/motion).
import { FaceLandmarker } from "@mediapipe/tasks-vision";
import type { FaceLandmarkerResult, FilesetResolver } from "@mediapipe/tasks-vision";
import { FACE_POINTS, FACE_POINT_NAMES, FACE_SHAPES, P } from "@canvas-ir/motion";
import type { FaceObservation, Landmark, SeenPose } from "@canvas-ir/motion";

/**
 * The face starts being tracked once it is this wide, ear to ear, in pixels of the camera's image: about 2.5 m away
 * with a 720p camera. On a still photo, cut and scaled up, a closed eye still told at 40 px; video is blurrier.
 */
export const FACE_ON = 56;

/** ...and stops once it is narrower than this, so it doesn't flicker on and off at the edge. */
const FACE_OFF = 44;

/** The cut around the head, as many times as wide as the face, and the size it is scaled to, in pixels. */
const AROUND = 2.2;

const CUT = 256;

/** Whether the face is being tracked, and if not, why. */
export type FaceStatus = "tracking" | "small" | "lost" | "no body";

/** Where a source image's face is cut from, in its pixels. */
interface Cut {
  readonly x: number;
  readonly y: number;
  readonly side: number;
  readonly width: number;
  readonly height: number;
}

type Source = HTMLVideoElement | HTMLCanvasElement;

type Files = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

const sizeOf = (source: Source) =>
  "videoWidth" in source
    ? { width: source.videoWidth, height: source.videoHeight }
    : { width: source.width, height: source.height };

export class FaceTracker {
  private readonly canvas: HTMLCanvasElement;

  private on = false;

  private clock = -Infinity;

  status: FaceStatus = "no body";

  /** How wide the face looked last, ear to ear, in pixels. */
  size = 0;

  constructor(
    private readonly landmarker: Pick<FaceLandmarker, "detectForVideo" | "close">,
    canvas = document.createElement("canvas"),
  ) {
    this.canvas = canvas;
    this.canvas.width = CUT;
    this.canvas.height = CUT;
  }

  static async load(files: Files): Promise<FaceTracker> {
    const create = (delegate: "GPU" | "CPU") =>
      FaceLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "./ar-vendor/face_landmarker.task", delegate },
        runningMode: "VIDEO",
        numFaces: 1,
        outputFaceBlendshapes: true,
      });
    return new FaceTracker(await create("GPU").catch(() => create("CPU")));
  }

  close(): void {
    this.landmarker.close();
  }

  /** The face of the person whose body is `pose`, in this image at `clock` ms; undefined when it is too small or not found. */
  see(source: Source, pose: SeenPose | undefined, clock: number): FaceObservation | undefined {
    if (!pose) {
      this.noBody();
      return undefined;
    }
    const cut = this.cutOf(source, pose);
    if (!cut) {
      return undefined;
    }
    const context = this.canvas.getContext("2d");
    context?.drawImage(source, cut.x, cut.y, cut.side, cut.side, 0, 0, CUT, CUT);
    this.clock = Math.max(clock, this.clock + 1);
    const found = this.landmarker.detectForVideo(this.canvas, this.clock);
    const face = faceIn(found, cut, this.size);
    this.status = face ? "tracking" : "lost";
    return face;
  }

  /** The square around the head to look in, while the face is big enough; null when it isn't, or no head is seen. */
  private cutOf(source: Source, pose: SeenPose): Cut | null {
    const { width, height } = sizeOf(source);
    const [nose, left, right] = [P.nose, P.leftEar, P.rightEar].map((index) => pose.image[index]);
    if (!nose || !left || !right || (nose.visibility ?? 1) < 0.5) {
      this.noBody();
      return null;
    }
    this.size = Math.hypot((left.x - right.x) * width, (left.y - right.y) * height);
    this.on = this.size >= (this.on ? FACE_OFF : FACE_ON);
    if (!this.on) {
      this.status = "small";
      return null;
    }
    const side = Math.min(this.size * AROUND, width, height);
    const middle = { x: nose.x * width, y: nose.y * height - this.size * 0.1 };
    const clamp = (at: number, most: number) => Math.min(Math.max(0, at - side / 2), most - side);
    return { x: clamp(middle.x, width), y: clamp(middle.y, height), side, width, height };
  }

  private noBody(): void {
    this.status = "no body";
    this.on = false;
    this.size = 0;
  }
}

/** A point found in the cut, in the whole image's terms: x and y 0 to 1, z in units of its width. */
const inImage = (point: Landmark, cut: Cut): Landmark => ({
  x: (cut.x + point.x * cut.side) / cut.width,
  y: (cut.y + point.y * cut.side) / cut.height,
  z: (point.z * cut.side) / cut.width,
});

/** The face found in the cut, if any, as a frame keeps it. */
const faceIn = (
  found: FaceLandmarkerResult,
  cut: Cut,
  size: number,
): FaceObservation | undefined => {
  const [mesh] = found.faceLandmarks;
  const shapes = found.faceBlendshapes[0]?.categories ?? [];
  if (!mesh || !shapes.length) {
    return undefined;
  }
  const byName = new Map(shapes.map((shape) => [shape.categoryName, shape.score]));
  const points = FACE_POINT_NAMES.flatMap((name) => {
    const point = mesh[FACE_POINTS[name]];
    return point ? [inImage(point, cut)] : [];
  });
  return { weights: FACE_SHAPES.map((shape) => byName.get(shape) ?? 0), points, size };
};
