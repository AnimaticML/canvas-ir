import type { Observation } from "@canvas-ir/observation";
import { element } from "../world/controls";

export function figure(image: Element, title: string): HTMLElement {
  const frame = document.createElement("figure");
  const caption = document.createElement("figcaption");
  caption.textContent = title;
  frame.append(image, caption);
  return frame;
}

export function frames(...views: HTMLElement[]): void {
  element("review-views", HTMLDivElement).replaceChildren(...views);
}

export function svgFrames(result: Observation, label = ""): HTMLElement[] {
  if (result.status !== "ready") {
    throw new Error(`Capture: ${result.status}`);
  }
  return result.views.map(({ id, svg }) => {
    const image = document.createElement("img");
    const title = label ? `${label} · ${id}` : id;
    image.alt = title;
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return figure(image, title);
  });
}

export function report(value: object): void {
  element("review-result", HTMLPreElement).textContent = JSON.stringify(value, null, 2);
}

type Action = () => void | Promise<void>;

export function bindReview(actions: Record<string, Action | null>, render: Action) {
  const controls = element("review-actions", HTMLFieldSetElement);
  const notice = element("review-error", HTMLParagraphElement);
  async function run(action?: Action): Promise<void> {
    controls.disabled = true;
    try {
      await action?.();
      await render();
      notice.hidden = true;
    } catch (error) {
      notice.textContent = error instanceof Error ? error.message : String(error);
      notice.hidden = false;
    } finally {
      controls.disabled = false;
    }
  }
  for (const [id, action] of Object.entries(actions)) {
    element(id, HTMLButtonElement).addEventListener("click", () => {
      void run(action ?? undefined);
    });
  }
  void run();
  return run;
}
