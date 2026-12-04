import type { Board } from "@canvas-ir/toolkit";
import type { RecordingContext } from "canvas-ir";
import { element } from "./controls";
import { resolveFixtureWork } from "./spatial-desk";
import type { Layout } from "./board-state";
import type { WorkPlacement } from "./work-placement";

function drawCard(context: RecordingContext, placement: WorkPlacement): void {
  const { x, y } = placement.position;
  const work = resolveFixtureWork(placement.target);
  context.fillStyle = "#eef1f8";
  context.beginPath();
  context.roundRect(x, y, 276, 68, 9);
  context.fill();
  context.fillStyle = "#172942";
  context.textBaseline = "top";
  context.font = "700 21px system-ui";
  context.fillText(work?.title ?? "Unavailable work", x + 16, y + 9);
  if (work) {
    context.font = "500 15px system-ui";
    context.fillText(work.type, x + 16, y + 38);
  }
}

type WorkBoard = Pick<Board, "drawGroup" | "scene" | "selected" | "on" | "reveal" | "stopFlight">;

export class BoardWorks {
  private readonly dialog = element("work-viewer", HTMLDialogElement);

  private readonly frame = element("work-frame", HTMLIFrameElement);

  private readonly openButton = element("open-work", HTMLButtonElement);

  constructor(
    private readonly board: WorkBoard,
    private readonly layout: Layout,
  ) {}

  restore(): void {
    for (const placement of Object.values(this.layout.works)) {
      const work = resolveFixtureWork(placement.target);
      const label = work ? `${work.title}, ${work.type}` : "Unavailable work";
      this.board.drawGroup(
        placement.id,
        (context) => {
          drawCard(context, placement);
        },
        { role: "img", label, source: "work" },
      );
    }
  }

  bindControls(): void {
    const selection = element("desk-selection", HTMLElement);
    const focusButton = element("focus-work", HTMLButtonElement);
    this.board.on("selected", () => {
      const placement = this.selected();
      const work = placement && resolveFixtureWork(placement.target);
      selection.textContent = work?.title ?? (placement ? "Unavailable work" : "Select a work");
      focusButton.disabled = !placement;
      this.openButton.disabled = !work;
    });
    focusButton.addEventListener("click", () => {
      const placement = this.selected();
      const bounds = placement && this.board.scene.bounds(placement.id);
      if (bounds) {
        this.board.reveal(bounds);
      }
    });
    this.openButton.addEventListener("click", () => {
      this.open();
    });
    element("return-to-desk", HTMLButtonElement).addEventListener("click", () => {
      this.dialog.close();
    });
    this.dialog.addEventListener("close", () => {
      this.frame.removeAttribute("src");
    });
  }

  private selected(): WorkPlacement | undefined {
    const [id] = this.board.selected;
    return this.board.selected.length === 1 && id && Object.hasOwn(this.layout.works, id)
      ? this.layout.works[id]
      : undefined;
  }

  private open(): void {
    const placement = this.selected();
    const work = placement && resolveFixtureWork(placement.target);
    if (work) {
      this.board.stopFlight();
      this.frame.title = work.title;
      this.frame.src = work.href;
      this.dialog.showModal();
    }
  }

  sync(): void {
    this.layout.works = Object.fromEntries(
      Object.values(this.layout.works).flatMap((placement) => {
        const bounds = this.board.scene.bounds(placement.id);
        return bounds
          ? [[placement.id, { ...placement, position: { x: bounds.x, y: bounds.y } }]]
          : [];
      }),
    );
  }
}
