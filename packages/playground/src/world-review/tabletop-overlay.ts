import { frameIsFresh } from "./tabletop";
import type { locateTabletop } from "./tabletop";

function findMarks() {
  const overlay = document.querySelector("#tabletop-overlay");
  const outline = overlay?.querySelector("polygon");
  const piece = overlay?.querySelector("circle");
  if (!overlay || !outline || !piece) {
    throw new Error("Missing tabletop camera overlay");
  }
  return { overlay, outline, piece };
}

export class TabletopOverlay {
  private readonly marks = findMarks();

  private drawnAt: number | undefined;

  draw(
    sample: ReturnType<typeof locateTabletop>,
    { width, height }: HTMLCanvasElement,
    now: number,
  ): void {
    if (!sample) {
      this.clear();
      return;
    }
    const { overlay, outline, piece } = this.marks;
    this.drawnAt = now;
    overlay.setAttribute("viewBox", `0 0 ${String(width)} ${String(height)}`);
    outline.setAttribute(
      "points",
      sample.outline.map(({ x, y }) => `${String(x)},${String(y)}`).join(" "),
    );
    if (sample.piece) {
      piece.setAttribute("cx", String(sample.piece.image.x));
      piece.setAttribute("cy", String(sample.piece.image.y));
    }
    piece.setAttribute("visibility", sample.piece ? "visible" : "hidden");
    overlay.setAttribute("visibility", "visible");
  }

  expire(now: number): void {
    if (!frameIsFresh(this.drawnAt, now)) {
      this.clear();
    }
  }

  clear(): void {
    this.drawnAt = undefined;
    this.marks.overlay.setAttribute("visibility", "hidden");
    this.marks.piece.setAttribute("visibility", "hidden");
  }
}
