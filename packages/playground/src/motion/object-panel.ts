// The lab's controls for real objects: whether they are looked for, which kinds, only near the hands, and the ones
// clicked away.
import type { Capture } from "./capture";

const byId = (id: string): HTMLElement | null => document.getElementById(id);

/** The kinds typed, as the detector names them. */
const kindsIn = (text: string): string[] =>
  text
    .split(",")
    .map((kind) => kind.trim().toLowerCase())
    .filter(Boolean);

export class ObjectPanel {
  private readonly toggle = byId("objects") as HTMLInputElement;

  private readonly kinds = byId("object-kinds") as HTMLInputElement;

  private readonly near = byId("objects-near-hands") as HTMLInputElement;

  private readonly status = byId("object-status") as HTMLOutputElement;

  constructor(private readonly capture: Capture) {
    this.toggle.addEventListener("change", () => void this.look());
    this.kinds.addEventListener("change", () => void this.apply());
    this.near.addEventListener("change", () => void this.apply());
    byId("objects-forget")?.addEventListener("click", () => {
      const tracker = this.capture.objectLoad.tracker;
      if (tracker) {
        tracker.ignored = [];
      }
      this.show();
    });
  }

  /** A click on the image, as shares of it: the object under it is no longer seen. */
  clicked(point: { x: number; y: number }): void {
    if (this.toggle.checked && this.capture.objectLoad.tracker?.ignoreAt(point)) {
      this.show();
    }
  }

  private async look(): Promise<void> {
    const ready = this.capture.objectLoad.look(this.toggle.checked);
    this.show();
    await ready;
    await this.apply();
  }

  /** The kinds and nearness chosen, given to the detector. */
  private async apply(): Promise<void> {
    const tracker = this.capture.objectLoad.tracker;
    if (tracker) {
      tracker.nearHands = this.near.checked;
      await tracker.lookFor(kindsIn(this.kinds.value));
    }
    this.show();
  }

  private show(): void {
    this.status.textContent = this.toggle.checked ? this.said() : "";
  }

  /** What the detector is doing, in words. */
  private said(): string {
    const { error, loading, tracker } = this.capture.objectLoad;
    if (loading) {
      return "Loading object detector…";
    }
    if (error) {
      return `Object detector unavailable. Turn Objects off and on to retry. ${error}`;
    }
    const ignored = tracker?.ignored.length ?? 0;
    return ignored ? `${String(ignored)} clicked away` : "";
  }
}
