import type { Board } from "@canvas-ir/toolkit";
import type { Point, RecordingContext } from "canvas-ir";
import { element } from "./controls";
import { resolveFixtureWork } from "./spatial-desk";
import type { Layout } from "./board-state";
import { workPlacement } from "./work-placement";
import type { WorkPlacement } from "./work-placement";

const CARD_SIZE = { width: 276, height: 68 };

function drawCard(context: RecordingContext, placement: WorkPlacement): void {
  const { x, y } = placement.position;
  const work = resolveFixtureWork(placement.target);
  context.fillStyle = "#eef1f8";
  context.beginPath();
  context.roundRect(x, y, CARD_SIZE.width, CARD_SIZE.height, 9);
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

type WorkBoard = Pick<
  Board,
  | "drawGroup"
  | "scene"
  | "selected"
  | "on"
  | "reveal"
  | "stopFlight"
  | "select"
  | "render"
  | "exists"
>;

export class BoardWorks {
  private readonly dialog = element("work-viewer", HTMLDialogElement);

  private readonly frame = element("work-frame", HTMLIFrameElement);

  private readonly openButton = element("open-work", HTMLButtonElement);

  constructor(
    private readonly board: WorkBoard,
    private readonly layout: Layout,
    private readonly commit: () => void,
  ) {}

  restore(): void {
    for (const placement of Object.values(this.layout.works)) {
      this.mount(placement);
    }
  }

  private mount(placement: WorkPlacement): void {
    const work = resolveFixtureWork(placement.target);
    const label = work ? `${work.title}, ${work.type}` : "Unavailable work";
    this.board.drawGroup(
      placement.id,
      (context) => {
        drawCard(context, placement);
      },
      { role: "button", label, source: "work" },
    );
  }

  activate(id: string): boolean {
    if (!Object.hasOwn(this.layout.works, id) || !this.board.exists(id)) {
      return false;
    }
    this.board.select([id]);
    return true;
  }

  add(target: string, position: Point): string {
    if (!resolveFixtureWork(target)) {
      throw new Error("Choose a work from the fixture catalog");
    }
    const id = `work:${crypto.randomUUID()}`;
    const placement = workPlacement(id, position, target);
    if (this.board.exists(id)) {
      throw new Error(`The board already contains ${id}`);
    }
    this.mount(placement);
    this.layout.works[id] = placement;
    this.commit();
    this.board.render();
    return id;
  }

  nearbyPosition(fallback: Point): Point {
    const selected = this.selected();
    if (!selected) {
      return fallback;
    }
    const { x, y } = selected.position;
    const step = CARD_SIZE.height + 12;
    const slots = Object.values(this.layout.works);
    for (let index = 1; index <= slots.length; index += 1) {
      const next = y + step * index;
      const occupied = slots.some(
        ({ position }) =>
          Math.abs(position.x - x) < CARD_SIZE.width &&
          Math.abs(position.y - next) < CARD_SIZE.height,
      );
      if (!occupied) {
        return { x, y: next };
      }
    }
    return fallback;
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
      this.openButton.focus();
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
