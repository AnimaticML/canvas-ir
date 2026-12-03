import HavokPhysics from "@babylonjs/havok";
import { BreakableBoard } from "@canvas-ir/world-example/breakable";
import bundled from "@canvas-ir/world-example/breakable.world" with { type: "text" };
import { element } from "../world/controls";
import { saveWorldFile } from "../world/files";
import { drawBoard, wallDetails } from "./view";
import { watchWorldFile } from "./open-world";

type Havok = Parameters<typeof BreakableBoard.open>[1];

class BreakableReview {
  private source = bundled;

  private board: BreakableBoard;

  private frame = 0;

  private readonly svg = document.querySelector<SVGSVGElement>("#corridor");

  private readonly status = element("result", HTMLParagraphElement);

  private readonly detail = element("impact", HTMLOutputElement);

  private readonly cancelImport = watchWorldFile(
    element("world-file", HTMLInputElement),
    (source) => {
      this.replace(source);
    },
    (message) => {
      this.status.textContent = message;
    },
  );

  private readonly buttons = [
    element("gentle", HTMLButtonElement),
    element("strong", HTMLButtonElement),
  ] as const;

  constructor(private readonly wasm: Havok) {
    this.board = BreakableBoard.open(this.source, wasm);
    this.buttons[0].addEventListener("click", () => {
      this.run(1.8);
    });
    this.buttons[1].addEventListener("click", () => {
      this.run(6);
    });
    element("reset", HTMLButtonElement).addEventListener("click", () => {
      this.cancelImport();
      this.replace(this.source);
    });
    element("save-world", HTMLButtonElement).addEventListener("click", () => {
      saveWorldFile("breakable-board", this.source);
    });
    window.addEventListener("pagehide", () => {
      this.cancelImport();
      cancelAnimationFrame(this.frame);
      this.board.dispose();
    });
    this.show("Ready");
    this.enablePush(true);
  }

  private replace(source: string): void {
    const next = BreakableBoard.open(source, this.wasm);
    cancelAnimationFrame(this.frame);
    this.board.dispose();
    this.source = source;
    this.board = next;
    this.show("Ready");
    this.enablePush(true);
  }

  private enablePush(enabled: boolean): void {
    for (const button of this.buttons) {
      button.disabled = !enabled;
    }
  }

  private run(speed: number): void {
    this.enablePush(false);
    this.show("Moving");
    let count = 0;
    const step = (): void => {
      // Two fixed simulation ticks per rendered frame keep the example brief.
      this.board.step(speed);
      this.board.step(speed);
      count += 2;
      if (count < 150) {
        this.show();
        this.frame = requestAnimationFrame(step);
        return;
      }
      const crossed = this.board.crossed();
      this.show(crossed ? "Tile reached the other side" : "Tile stopped at the wall");
    };
    this.frame = requestAnimationFrame(step);
  }

  private show(message?: string): void {
    const snapshot = this.board.read();
    if (this.svg) {
      drawBoard(this.svg, snapshot);
    }
    this.detail.value = wallDetails(snapshot);
    if (message) {
      this.status.textContent = message;
    }
  }
}

try {
  const wasm = await HavokPhysics({ locateFile: () => "./HavokPhysics.wasm" });
  new BreakableReview(wasm);
} catch (error) {
  element("result", HTMLParagraphElement).textContent =
    error instanceof Error ? error.message : String(error);
}
