import { loadCV, Vision } from "../ar/vision";
import { element } from "../world/controls";
import type { MoveSelection } from "./play-input";
import { MarkerMove, locateTabletop, pieceMarker } from "./tabletop";
import { TabletopOverlay } from "./tabletop-overlay";

class TabletopCamera {
  private readonly video = element("tabletop-video", HTMLVideoElement);

  private readonly status = element("tabletop-status", HTMLParagraphElement);

  private readonly binding = element("tabletop-binding", HTMLParagraphElement);

  private readonly confirmation = element("tabletop-confirm", HTMLButtonElement);

  private readonly frame = document.createElement("canvas");

  private marker: MarkerMove;

  private readonly overlay = new TabletopOverlay();

  private detector: Promise<Vision> | undefined;

  private timer: ReturnType<typeof setInterval> | undefined;

  private stream: MediaStream | undefined;

  private generation = 0;

  private lastFrame = -1;

  constructor(selection: MoveSelection, submit: (selection: MoveSelection) => void) {
    this.marker = new MarkerMove(selection);
    this.showBinding(selection);
    element("tabletop-start", HTMLButtonElement).addEventListener("click", () => {
      void this.run(() => this.start());
    });
    element("tabletop-stop", HTMLButtonElement).addEventListener("click", () => {
      this.stop();
    });
    element("tabletop-markers", HTMLButtonElement).addEventListener("click", () => {
      void this.run(() => this.showMarkers());
    });
    this.confirmation.addEventListener("click", () => {
      const selection = this.marker.confirm(performance.now());
      if (selection) {
        submit(selection);
        this.status.textContent = "Move submitted. Move the piece out of the goal to rearm.";
      }
      this.confirmation.disabled = true;
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this.stop();
      }
    });
    window.addEventListener("pagehide", () => {
      this.stop();
    });
  }

  bind(selection: MoveSelection): void {
    this.marker = new MarkerMove(selection);
    this.showBinding(selection);
    this.lastFrame = this.video.currentTime;
    this.confirmation.disabled = true;
    this.overlay.clear();
    if (this.stream) {
      this.status.textContent = "Waiting for a new camera frame.";
    }
  }

  private showBinding({ objectId, destinationId }: MoveSelection): void {
    this.binding.textContent = `Marker ${String(pieceMarker)} → ${objectId}. Goal zone → ${destinationId}.`;
  }

  private vision(): Promise<Vision> {
    this.detector ??= loadCV("../ar-vendor/opencv.js")
      .then((opencv) => new Vision(opencv))
      .catch((error: unknown) => {
        this.detector = undefined;
        throw error;
      });
    return this.detector;
  }

  private async run(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (error) {
      this.status.textContent = error instanceof Error ? error.message : String(error);
    }
  }

  private async showMarkers(): Promise<void> {
    const vision = await this.vision();
    const cards = [0, 1, 2, 3, pieceMarker].map((id) => {
      const card = document.createElement("figure");
      const label = document.createElement("figcaption");
      label.textContent = `Marker ${String(id)}`;
      card.append(vision.marker(id), label);
      return card;
    });
    element("tabletop-sheet", HTMLDivElement).replaceChildren(...cards);
  }

  private async start(): Promise<void> {
    this.stop();
    const generation = this.generation;
    this.status.textContent = "Loading marker tracker…";
    const vision = await this.vision();
    if (generation !== this.generation) {
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 640 } },
    });
    if (generation !== this.generation) {
      stream.getTracks().forEach((track) => {
        track.stop();
      });
      return;
    }
    this.stream = stream;
    this.video.srcObject = stream;
    try {
      await this.video.play();
    } catch (error) {
      if (generation === this.generation) {
        this.stop();
        throw error;
      }
    }
    if (generation === this.generation) {
      this.video.hidden = false;
      this.timer = setInterval(() => {
        this.detect(vision);
      }, 100);
    }
  }

  private detect(vision: Vision): void {
    const now = performance.now();
    if (this.video.readyState >= 2 && this.video.currentTime !== this.lastFrame) {
      this.lastFrame = this.video.currentTime;
      try {
        const sample = locateTabletop(this.markers(vision), vision);
        const position = sample?.piece?.position;
        this.overlay.draw(sample, this.frame, now);
        this.marker.observe(position, now);
        this.showTracking(position !== undefined, now);
      } catch (error) {
        this.stop();
        this.status.textContent = error instanceof Error ? error.message : String(error);
      }
    }
    this.overlay.expire(now);
    this.confirmation.disabled = !this.marker.ready(now);
  }

  private showTracking(found: boolean, now: number): void {
    if (!found) {
      this.status.textContent = "Keep all four anchors and marker 10 in view.";
      return;
    }
    if (this.marker.rearmRequired) {
      this.status.textContent = "Piece found. Move it out of the goal to rearm.";
      return;
    }
    this.status.textContent = this.marker.ready(now)
      ? "Goal found. Confirm the marked move."
      : "Piece found. Slide it to the right-center goal area.";
  }

  private markers(vision: Vision) {
    const ratio = Math.min(1, 640 / this.video.videoWidth);
    this.frame.width = Math.round(this.video.videoWidth * ratio);
    this.frame.height = Math.round(this.video.videoHeight * ratio);
    const context = this.frame.getContext("2d", { willReadFrequently: true });
    if (!context) {
      return [];
    }
    const { width, height } = this.frame;
    context.drawImage(this.video, 0, 0, width, height);
    return vision.detect(context.getImageData(0, 0, width, height));
  }

  private stop(): void {
    this.generation += 1;
    clearInterval(this.timer);
    for (const track of this.stream?.getTracks() ?? []) {
      track.stop();
    }
    this.stream = undefined;
    this.video.srcObject = null;
    this.video.hidden = true;
    this.lastFrame = -1;
    this.marker.observe(undefined, performance.now());
    this.overlay.clear();
    this.confirmation.disabled = true;
    this.status.textContent = "Camera stopped.";
  }
}

export function mountTabletop(
  selection: MoveSelection,
  submit: (selection: MoveSelection) => void,
): TabletopCamera {
  element("tabletop", HTMLElement).hidden = false;
  return new TabletopCamera(selection, submit);
}
