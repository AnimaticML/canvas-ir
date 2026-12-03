import { element } from "../world/controls";
import { saveWorldFile } from "../world/files";
import source from "./lighting.world" with { type: "text" };
import { LightingBoard, lightLimit, pieceLimit } from "./model";
import { LightingScene } from "./scene";

function setRange(input: HTMLInputElement, limit: number): void {
  input.min = String(-limit);
  input.max = String(limit);
  input.step = "any";
}

class LightingReview {
  private board = new LightingBoard(source);

  private readonly scene = new LightingScene(
    element("lighting-preview", HTMLCanvasElement),
    this.board.texture,
  );

  private readonly lamp = element("live-light", HTMLInputElement);

  private readonly lightPosition = element("light-position", HTMLInputElement);

  private readonly piecePosition = element("piece-position", HTMLInputElement);

  private readonly file = element("lighting-file", HTMLInputElement);

  private readonly error = element("lighting-error", HTMLParagraphElement);

  private request = 0;

  constructor() {
    setRange(this.lightPosition, lightLimit);
    setRange(this.piecePosition, pieceLimit);
    this.lamp.addEventListener("change", () => {
      this.render();
    });
    this.wirePosition(
      this.lightPosition,
      (x) => {
        this.scene.previewLamp(x);
      },
      (x) => {
        this.board.moveLamp(x);
      },
    );
    this.wirePosition(
      this.piecePosition,
      (x) => {
        this.scene.previewPiece(x);
      },
      (x) => {
        this.board.movePiece(x);
      },
    );
    this.file.addEventListener("change", () => {
      void this.open();
    });
    element("save-lighting", HTMLButtonElement).addEventListener("click", () => {
      saveWorldFile("playground-lighting", this.board.source());
    });
    window.addEventListener("resize", () => {
      this.scene.resize();
    });
    window.addEventListener("pagehide", () => {
      this.scene.dispose();
    });
    this.render();
  }

  private wirePosition(
    slider: HTMLInputElement,
    preview: (x: number) => void,
    move: (x: number) => void,
  ): void {
    slider.addEventListener("input", () => {
      preview(slider.valueAsNumber);
    });
    slider.addEventListener("change", () => {
      move(slider.valueAsNumber);
      this.render();
    });
  }

  private async open(): Promise<void> {
    const file = this.file.files?.[0];
    this.file.value = "";
    if (!file) {
      return;
    }
    const request = ++this.request;
    try {
      const next = new LightingBoard(await file.text());
      if (request === this.request) {
        this.board = next;
        this.error.textContent = "";
        this.render();
      }
    } catch (error) {
      if (request === this.request) {
        this.error.textContent = error instanceof Error ? error.message : String(error);
      }
    }
  }

  private render(): void {
    this.lightPosition.value = String(this.board.lamp.x);
    this.piecePosition.value = String(this.board.piece.x);
    this.scene.show(this.board, this.lamp.checked);
  }
}

try {
  new LightingReview();
} catch (error) {
  element("lighting-error", HTMLParagraphElement).textContent =
    error instanceof Error ? error.message : String(error);
}
