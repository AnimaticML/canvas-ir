// The camera and the trackers: a camera stream through MediaPipe's pose and hand landmarkers, frame by frame, into the
// motion package's frames; and the video recorded beside them while a take is being recorded.
import { FilesetResolver, HandLandmarker, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { CameraInfo, Frame, HandObservation, Landmark, TakeImage } from "@canvas-ir/motion";
import type { FaceObservation, SeenObject, SeenPose } from "@canvas-ir/motion";
import { FaceTracker } from "./face-tracker";
import { FaceLoad } from "./face-load";
import { ObjectTracker } from "./object-tracker";
import { Tilt } from "./tilt";

export interface Captured {
  readonly frame: Frame;
  /** How long the trackers took on it, in milliseconds. */
  readonly ms: number;
}

const toLandmarks = (
  list: readonly { x: number; y: number; z: number; visibility?: number }[],
): Landmark[] =>
  list.map((l) =>
    l.visibility !== undefined && l.visibility !== 0
      ? { x: l.x, y: l.y, z: l.z, visibility: l.visibility }
      : { x: l.x, y: l.y, z: l.z },
  );

/** MediaPipe's pose and hand landmarkers, loaded once, run on any image source frame by frame into the motion package's frames. */
export class Trackers {
  private constructor(
    private readonly pose: PoseLandmarker,
    private readonly hands: HandLandmarker,
    /** How many people the pose tracker looks for. */
    private readonly people: number,
  ) {}

  private clock = -Infinity;

  /**
   * `pose` names the pose model: "full" (the default, served with the page) or "heavy" (slower, if it is served too).
   * Looking for more than one person, each frame gives the rest of them as its `others`.
   */
  static async load(gpu = true, pose: "full" | "heavy" = "full", people = 1): Promise<Trackers> {
    const files = await FilesetResolver.forVisionTasks("./ar-vendor/mediapipe");
    const model = `./ar-vendor/pose_landmarker_${pose}.task`;
    const poseTask = (delegate: "GPU" | "CPU") =>
      PoseLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: model, delegate },
        runningMode: "VIDEO",
        numPoses: people,
      });
    const hands = (delegate: "GPU" | "CPU") =>
      HandLandmarker.createFromOptions(files, {
        baseOptions: { modelAssetPath: "./ar-vendor/hand_landmarker.task", delegate },
        runningMode: "VIDEO",
        numHands: 2 * people,
      });
    const d = gpu ? "GPU" : "CPU";
    return new Trackers(
      await poseTask(d).catch(() => poseTask("CPU")),
      await hands(d).catch(() => hands("CPU")),
      people,
    );
  }

  /** Frees the trackers' models. */
  close(): void {
    this.pose.close();
    this.hands.close();
  }

  /** What the trackers find in one image at time `t` (ms, rising from call to call), as seen unmirrored. */
  detect(source: HTMLVideoElement | HTMLCanvasElement, t: number, clock = t): Frame {
    // The trackers need their clock to rise from call to call, whoever calls and however the caller times frames.
    clock = Math.max(clock, this.clock + 1);
    this.clock = clock;
    const p = this.pose.detectForVideo(source, clock);
    const h = this.hands.detectForVideo(source, clock);
    const hands: HandObservation[] = h.landmarks.map((image, i) => {
      const label = h.handedness[i]?.[0];
      // MediaPipe names hands as if the image were mirrored; this one is as captured, so its "Left" is the right hand.
      const side = label ? (label.categoryName === "Left" ? "right" : "left") : null;
      return {
        side,
        score: label?.score ?? 0,
        image: toLandmarks(image),
        world: toLandmarks(h.worldLandmarks[i] ?? []),
      };
    });
    const [pose, ...others] = p.landmarks.map((image, i) => ({
      image: toLandmarks(image),
      world: toLandmarks(p.worldLandmarks[i] ?? []),
    }));
    return { t, ...(pose ? { pose } : {}), hands, ...(this.people > 1 ? { others } : {}) };
  }
}

export class Capture {
  readonly video: HTMLVideoElement;

  private stream: MediaStream | null = null;

  /** Which way is up for the camera, from the phone's motion sensor. */
  private readonly tilt = new Tilt();

  private trackers: Trackers | null = null;

  private running = false;

  private start = 0;

  private recorder: MediaRecorder | null = null;

  private chunks: Blob[] = [];

  /** Small pictures of the camera kept while recording, to go in the take itself. */
  private images: TakeImage[] | null = null;

  private lastImage = -Infinity;

  private readonly still = document.createElement("canvas");

  /** How often a picture is kept while recording, in milliseconds, and how wide it is in pixels. */
  imageEvery = 250;

  imageWidth = 320;

  facing: "user" | "environment" = "user";

  /** How many people the trackers look for. */
  private people = 1;

  readonly faceLoad = new FaceLoad(async () =>
    FaceTracker.load(await FilesetResolver.forVisionTasks("./ar-vendor/mediapipe")),
  );

  get faces(): FaceTracker | null {
    return this.faceLoad.tracker;
  }

  /** The object detector, loaded the first time objects are looked for (object-tracker.ts). */
  readonly objectLoad = new FaceLoad(async () =>
    ObjectTracker.load(await FilesetResolver.forVisionTasks("./ar-vendor/mediapipe")),
  );

  constructor(
    video: HTMLVideoElement,
    private readonly onFrame: (c: Captured) => void,
  ) {
    this.video = video;
    video.playsInline = true;
    video.muted = true;
  }

  get active(): boolean {
    return this.running;
  }

  /** What is known of the camera: its image size, which way it faces and whether it is shown mirrored. */
  camera(): CameraInfo {
    const upward = this.tilt.up;
    return {
      width: this.video.videoWidth || 640,
      height: this.video.videoHeight || 480,
      facing: this.facing,
      mirrored: this.facing === "user",
      ...(upward ? { up: upward } : {}),
    };
  }

  /** Opens the camera facing the given way and loads the trackers. Throws if the camera is refused or missing. */
  async open(facing: "user" | "environment"): Promise<void> {
    this.close();
    this.facing = facing;
    this.tilt.start(facing);
    this.stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    this.video.srcObject = this.stream;
    await this.video.play();
    this.trackers ??= await Trackers.load(true, "full", this.people);
    this.running = true;
    this.start = performance.now();
    const loop = (): void => {
      if (!this.running) {
        return;
      }
      this.detect();
      if (this.video.requestVideoFrameCallback) {
        this.video.requestVideoFrameCallback(loop);
      } else {
        requestAnimationFrame(loop);
      }
    };
    loop();
  }

  /** Looks for up to this many people from now on, loading the trackers again for it. */
  lookFor(people: number): void {
    if (people === this.people) {
      return;
    }
    this.people = people;
    const old = this.trackers;
    this.trackers = null;
    old?.close();
    if (this.running) {
      void Trackers.load(true, "full", people).then((trackers) => {
        if (this.people === people) {
          this.trackers = trackers;
        } else {
          trackers.close();
        }
      });
    }
  }

  /** Looks for the tracked person's face from now on, or stops; loads the face tracker the first time. */
  lookAtFaces(wanted: boolean): Promise<void> {
    return this.faceLoad.look(wanted);
  }

  /** The objects kept in the camera's current image, about the person in `frame`, while objects are looked for. */
  objectsOf(frame: Frame): SeenObject[] | undefined {
    const objects = this.objectLoad.wanted ? this.objectLoad.tracker : null;
    return objects?.see(this.video, frame, performance.now());
  }

  /** The face of the person whose body is `pose`, in the camera's current image, when faces are looked for and it is big enough. */
  faceOf(pose: SeenPose | undefined): FaceObservation | undefined {
    return this.faceLoad.wanted ? this.faces?.see(this.video, pose, performance.now()) : undefined;
  }

  /** Restarts the clock: frames from now on are timed from zero, as a new take's are. */
  restartClock(): void {
    this.start = performance.now();
  }

  private lastVideoTime = -1;

  private detect(): void {
    if (
      !this.trackers ||
      this.video.readyState < 2 ||
      this.video.currentTime === this.lastVideoTime
    ) {
      return;
    }
    this.lastVideoTime = this.video.currentTime;
    const now = performance.now();
    const t = now - this.start;
    const frame = this.trackers.detect(this.video, t, now);
    const ms = performance.now() - now;
    if (this.images && t - this.lastImage >= this.imageEvery) {
      this.lastImage = t;
      const w = this.imageWidth;
      const h = Math.round((w * this.video.videoHeight) / this.video.videoWidth);
      this.still.width = w;
      this.still.height = h;
      this.still.getContext("2d")!.drawImage(this.video, 0, 0, w, h);
      this.images.push({ t, src: this.still.toDataURL("image/jpeg", 0.7) });
    }
    this.onFrame({ frame, ms });
  }

  /** Starts recording the camera's video, for a take. */
  record(): void {
    if (!this.stream) {
      return;
    }
    this.images = [];
    this.lastImage = -Infinity;
    this.chunks = [];
    const type = ["video/webm;codecs=vp9", "video/webm", "video/mp4"].find((t) =>
      MediaRecorder.isTypeSupported(t),
    );
    this.recorder = new MediaRecorder(this.stream, type ? { mimeType: type } : {});
    this.recorder.ondataavailable = (e) => e.data.size && this.chunks.push(e.data);
    this.recorder.start(250);
    this.restartClock();
  }

  /** The pictures kept while recording, taken away. */
  takeImages(): TakeImage[] {
    const images = this.images ?? [];
    this.images = null;
    return images;
  }

  /** Stops recording and gives the video. */
  stopRecording(): Promise<Blob | null> {
    const recorder = this.recorder;
    this.recorder = null;
    if (!recorder) {
      return Promise.resolve(null);
    }
    return new Promise((done) => {
      recorder.onstop = () =>
        done(new Blob(this.chunks, { type: recorder.mimeType || "video/webm" }));
      recorder.stop();
    });
  }

  close(): void {
    this.running = false;
    for (const t of this.stream?.getTracks() ?? []) {
      t.stop();
    }
    this.stream = null;
    this.video.srcObject = null;
  }
}
