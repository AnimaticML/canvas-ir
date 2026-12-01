// Calibrating two cameras away from the page. Looking for the fields of view fits the pair some 25 times, a second or
// more on a phone, which would freeze the camera view; so it runs in a worker (calibrate-worker.ts, built beside the
// page as motion-calibrate.js). Where the worker can't start (the dev server, an old browser), it runs on the page.
import { CameraRigCalibrator } from "@canvas-ir/motion";
import type { CalibrateOptions, CalibrationMoment, CameraRig } from "@canvas-ir/motion";

export interface CalibrateRequest {
  readonly id: number;
  readonly moments: readonly CalibrationMoment[];
  readonly options: CalibrateOptions;
}

export interface CalibrateAnswer {
  readonly id: number;
  readonly rig: CameraRig | null;
}

const onPage = (request: Omit<CalibrateRequest, "id">): CameraRig | null =>
  CameraRigCalibrator.from(request.moments).calibrate(request.options);

export class RigWorker {
  private worker: Worker | null | undefined;

  private readonly pending = new Map<
    number,
    { request: CalibrateRequest; done: (rig: CameraRig | null) => void }
  >();

  private lastId = 0;

  /** The rig from these moments, worked out in the worker when there is one. */
  calibrate(
    moments: readonly CalibrationMoment[],
    options: CalibrateOptions,
  ): Promise<CameraRig | null> {
    const worker = this.started();
    if (!worker) {
      return Promise.resolve(onPage({ moments, options }));
    }
    this.lastId += 1;
    const request = { id: this.lastId, moments, options };
    return new Promise((done) => {
      this.pending.set(request.id, { request, done });
      worker.postMessage(request);
    });
  }

  private started(): Worker | null {
    if (this.worker === undefined) {
      this.worker = this.start();
    }
    return this.worker;
  }

  private start(): Worker | null {
    try {
      const worker = new Worker(new URL("./motion-calibrate.js", document.baseURI), {
        type: "module",
      });
      worker.addEventListener("message", (event: MessageEvent<CalibrateAnswer>) => {
        this.answer(event.data);
      });
      worker.addEventListener("error", () => {
        this.fail();
      });
      return worker;
    } catch {
      return null;
    }
  }

  private answer(answer: CalibrateAnswer): void {
    this.pending.get(answer.id)?.done(answer.rig);
    this.pending.delete(answer.id);
  }

  /** The worker didn't load: from now on, and for what it was asked, calibrate on the page. */
  private fail(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const { request, done } of this.pending.values()) {
      done(onPage(request));
    }
    this.pending.clear();
  }
}
