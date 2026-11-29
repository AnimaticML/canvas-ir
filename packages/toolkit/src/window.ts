// The parts every demo window shares: a close button at the left of its
// title bar, as on a desktop, where the title starts after it.
import type { ComponentSpec, RecordingContext, Rect } from "canvas-ir";
import { FONT } from "./controls";

/** Where a window's title starts, after its close button. */
export const TITLE_LEFT = 46;

/** The close button in a title bar `title` tall, in the window's own units. */
export const closeBox = (title: number): Rect => ({
  x: 12,
  y: (title - 24) / 2,
  width: 24,
  height: 24,
});

export const inBox = (options: { readonly x: number; readonly y: number }, box: Rect): boolean =>
  options.x >= box.x &&
  options.x <= box.x + box.width &&
  options.y >= box.y &&
  options.y <= box.y + box.height;

/** A round button with a cross, light on a light title bar or dark on a dark one. */
export const drawClose = (ctx: RecordingContext, box: Rect, dark = false): void => {
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  ctx.beginGroup({ meta: { role: "button", label: "Close" } });
  ctx.beginPath();
  ctx.arc(centerX, centerY, box.width / 2, 0, Math.PI * 2);
  ctx.fillStyle = dark ? "#1e293b" : "#f1f5f9";
  ctx.fill();
  ctx.strokeStyle = dark ? "#cbd5e1" : "#475569";
  ctx.lineWidth = 1.6;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(centerX - 4.5, centerY - 4.5);
  ctx.lineTo(centerX + 4.5, centerY + 4.5);
  ctx.moveTo(centerX + 4.5, centerY - 4.5);
  ctx.lineTo(centerX - 4.5, centerY + 4.5);
  ctx.stroke();
  ctx.lineCap = "butt";
  ctx.endGroup();
};

/** The title bar's height in a frame around drawn content. */
export const WINDOW_BAR = 40;

/** A title bar above `rect`, with a soft shadow, and a border around both. */
const drawFrame = (ctx: RecordingContext, rect: Rect, title: string): void => {
  ctx.translate(rect.x, rect.y - WINDOW_BAR);
  ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.roundRect(0, 0, rect.width, WINDOW_BAR, [10, 10, 0, 0]);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = "#cbd5e1";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, rect.width - 1, WINDOW_BAR + rect.height - 1, 10);
  ctx.stroke();
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(0, WINDOW_BAR - 1, rect.width, 1);
  ctx.font = `600 15px ${FONT}`;
  ctx.fillStyle = "#0f172a";
  ctx.textBaseline = "middle";
  ctx.fillText(title, TITLE_LEFT, WINDOW_BAR / 2);
};

/**
 * A window frame for content drawn straight on the board, such as the pelican
 * or the physics sandbox: a title bar above `rect` with the close button, and
 * a border around it. It draws nothing over the content, so it can be mounted
 * after it; the host moves the content and its frame together.
 */
export const windowFrame = (options: {
  id: string;
  title: string;
  rect: Rect;
  onClose: () => void;
}): ComponentSpec<null> => {
  const { rect } = options;
  const close = closeBox(WINDOW_BAR);
  return {
    id: options.id,
    state: null,
    meta: { role: "dialog", label: options.title, source: "window frame" },
    cursor: () => "default",
    draw: (ctx) => {
      drawFrame(ctx, rect, options.title);
      ctx.beginGroup({ id: "close" });
      drawClose(ctx, close);
      ctx.endGroup();
    },
    on: {
      click: (event) => {
        if (!event.path.some((id) => id === "close" || id.endsWith("/close"))) {
          return;
        }
        event.stopPropagation();
        options.onClose();
      },
    },
  };
};
