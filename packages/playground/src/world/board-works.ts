import type { Board, Palette } from "@canvas-ir/toolkit";
import type { Point, RecordingContext } from "canvas-ir";
import { element } from "./controls";
import type { Layout } from "./board-state";
import { workPlacement } from "./work-placement";
import type { ResolvedWork, WorkPlacement, WorkResolver } from "./work-placement";

const CARD_SIZE = { width: 276, height: 68 };

const UNAVAILABLE_WORK = "Unavailable work";

function drawCard(
  context: RecordingContext,
  { x, y }: Point,
  { work, colors }: { work: ResolvedWork | undefined; colors: Palette },
): void {
  const ink = work ? colors.accent : colors.muted;
  context.fillStyle = work ? (colors.accentFill ?? colors.panel) : colors.panel;
  context.beginPath();
  context.roundRect(x + 0.5, y + 0.5, CARD_SIZE.width - 1, CARD_SIZE.height - 1, 9);
  context.fill();
  context.fillStyle = ink;
  context.strokeStyle = ink;
  context.stroke();
  context.textBaseline = "top";
  context.font = "700 21px system-ui";
  context.fillText(work?.title ?? UNAVAILABLE_WORK, x + 16, y + 9);
  if (work) {
    context.font = "500 15px system-ui";
    context.fillText(work.type, x + 16, y + 38);
  }
}

function selectedCount(count: number): string {
  return count === 1 ? "1 work selected" : `${String(count)} works selected`;
}

function workLabel(placement?: WorkPlacement, work?: ResolvedWork): string {
  if (!placement) {
    return "Select a work";
  }
  return work?.title ?? UNAVAILABLE_WORK;
}

type WorkBoard = Pick<
  Board,
  | "drawGroup"
  | "scene"
  | "boxOf"
  | "selected"
  | "on"
  | "reveal"
  | "stopFlight"
  | "select"
  | "render"
  | "exists"
>;

interface WorkBoardOptions {
  readonly resolve: WorkResolver;
  readonly commit: () => void;
  readonly colors: () => Palette;
}

export class BoardWorks {
  constructor(
    private readonly board: WorkBoard,
    private readonly layout: Layout,
    private readonly options: WorkBoardOptions,
  ) {}

  restore(): void {
    for (const placement of Object.values(this.layout.works)) {
      this.mount(placement, this.options.resolve(placement.target));
    }
  }

  refresh(): void {
    for (const placement of Object.values(this.layout.works)) {
      const bounds = this.board.scene.bounds(placement.id);
      if (bounds) {
        this.mount({ ...placement, position: bounds }, this.options.resolve(placement.target));
      }
    }
  }

  private mount(placement: WorkPlacement, work?: ResolvedWork): void {
    const label = work ? `${work.title}, ${work.type}` : UNAVAILABLE_WORK;
    this.board.drawGroup(
      placement.id,
      (context) => {
        drawCard(context, placement.position, { work, colors: this.options.colors() });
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
    const work = this.options.resolve(target);
    if (!work) {
      throw new Error(UNAVAILABLE_WORK);
    }
    const id = `work:${crypto.randomUUID()}`;
    const placement = workPlacement(id, position, target);
    if (this.board.exists(id)) {
      throw new Error(`The board already contains ${id}`);
    }
    this.mount(placement, work);
    this.layout.works[id] = placement;
    this.options.commit();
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

  find(query: string) {
    const needle = query.trim().toLowerCase();
    return Object.values(this.layout.works).flatMap(({ id, target, position }) => {
      const work = this.options.resolve(target);
      return work?.title.toLowerCase().includes(needle)
        ? [{ id, position, title: work.title }]
        : [];
    });
  }

  locate(id: string): boolean {
    const placement = Object.hasOwn(this.layout.works, id) && this.layout.works[id];
    if (!placement || !this.options.resolve(placement.target) || !this.activate(id)) {
      return false;
    }
    this.focus();
    return true;
  }

  private selectedWorkIds(): string[] {
    return this.board.selected.filter((id) => Object.hasOwn(this.layout.works, id));
  }

  private focus(): void {
    const bounds = this.board.boxOf(this.selectedWorkIds());
    if (bounds) {
      this.board.reveal(bounds);
    }
  }

  bindControls(): void {
    const selection = element("desk-selection", HTMLElement);
    const focusButton = element("focus-work", HTMLButtonElement);
    const openButton = element("open-work", HTMLButtonElement);
    this.board.on("selected", () => {
      const placement = this.selected();
      const work = placement && this.options.resolve(placement.target);
      const count = this.selectedWorkIds().length;
      selection.textContent =
        count > 0 && !placement ? selectedCount(count) : workLabel(placement, work);
      focusButton.disabled = count === 0;
      openButton.disabled = !work;
    });
    focusButton.addEventListener("click", () => {
      this.focus();
    });
    this.bindViewer(openButton);
  }

  private bindViewer(openButton: HTMLButtonElement): void {
    const dialog = element("work-viewer", HTMLDialogElement);
    const frame = element("work-frame", HTMLIFrameElement);
    const defaultTitle = frame.title;
    openButton.addEventListener("click", () => {
      const placement = this.selected();
      const work = placement && this.options.resolve(placement.target);
      if (!work) {
        return;
      }
      this.board.stopFlight();
      frame.title = work.title;
      frame.src = work.href;
      dialog.showModal();
    });
    element("return-to-desk", HTMLButtonElement).addEventListener("click", () => {
      dialog.close();
    });
    dialog.addEventListener("close", () => {
      frame.removeAttribute("src");
      frame.title = defaultTitle;
      openButton.focus();
    });
  }

  private selected(): WorkPlacement | undefined {
    const [id] = this.board.selected;
    return this.board.selected.length === 1 && id && Object.hasOwn(this.layout.works, id)
      ? this.layout.works[id]
      : undefined;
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
