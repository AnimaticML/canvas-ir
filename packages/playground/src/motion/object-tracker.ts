// Real objects in the camera's image, found by MediaPipe's object detector (EfficientDet-Lite0, which knows the 80
// kinds of the COCO set: tables, chairs, cups, balls, phones...). Which kinds are looked for can be limited, objects
// can be kept only near the person's hands, and any object can be clicked away (object-filter.ts).
import { ObjectDetector } from "@mediapipe/tasks-vision";
import type { FilesetResolver } from "@mediapipe/tasks-vision";
import type { Frame, SeenObject } from "@canvas-ir/motion";
import { keepObjects, objectAt } from "./object-filter";

type Files = Awaited<ReturnType<typeof FilesetResolver.forVisionTasks>>;

type Source = HTMLVideoElement | HTMLCanvasElement;

/** How sure the detector must be of an object, and the most it gives for one image. */
const SURE = 0.4;

const MOST = 8;

const sizeOf = (source: Source) =>
  "videoWidth" in source
    ? { width: source.videoWidth, height: source.videoHeight }
    : { width: source.width, height: source.height };

export class ObjectTracker {
  private clock = -Infinity;

  /** Objects clicked away: an object of the same kind where one of these was isn't kept. */
  ignored: SeenObject[] = [];

  /** Whether only objects near the person's hands are kept. */
  nearHands = false;

  /** What was kept last. */
  last: SeenObject[] = [];

  private constructor(private readonly detector: ObjectDetector) {}

  static async load(files: Files): Promise<ObjectTracker> {
    const create = (delegate: "GPU" | "CPU") =>
      ObjectDetector.createFromOptions(files, {
        baseOptions: { modelAssetPath: "./ar-vendor/efficientdet_lite0.tflite", delegate },
        runningMode: "VIDEO",
        scoreThreshold: SURE,
        maxResults: MOST,
      });
    return new ObjectTracker(await create("GPU").catch(() => create("CPU")));
  }

  /** Looks only for these kinds, as the detector names them ("cup", "dining table"); for every kind when none are given. */
  async lookFor(kinds: readonly string[]): Promise<void> {
    await this.detector.setOptions({ categoryAllowlist: [...kinds] });
  }

  /** The objects kept in this image at `clock` ms, of the person in `frame`. */
  see(source: Source, frame: Frame, clock: number): SeenObject[] {
    this.clock = Math.max(clock, this.clock + 1);
    const { width, height } = sizeOf(source);
    const found = this.detector
      .detectForVideo(source, this.clock)
      .detections.flatMap((detection) => {
        const kind = detection.categories[0];
        const box = detection.boundingBox;
        return kind && box && width > 0 && height > 0
          ? [
              {
                name: kind.categoryName,
                score: kind.score,
                box: {
                  x: box.originX / width,
                  y: box.originY / height,
                  width: box.width / width,
                  height: box.height / height,
                },
              },
            ]
          : [];
      });
    this.last = keepObjects(found, frame, { ignored: this.ignored, nearHands: this.nearHands });
    return this.last;
  }

  /** Stops keeping the object last seen under this point of the image; whether there was one. */
  ignoreAt(point: { x: number; y: number }): boolean {
    const object = objectAt(this.last, point);
    if (object) {
      this.ignored.push(object);
      this.last = this.last.filter((each) => each !== object);
    }
    return !!object;
  }

  close(): void {
    this.detector.close();
  }
}
