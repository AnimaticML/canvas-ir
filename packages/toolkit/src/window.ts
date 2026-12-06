// The parts every demo window shares: a close button at the left of its
// title bar, as on a desktop, where the title starts after it.
import type { ComponentSpec, RecordingContext, Rect } from "canvas-ir";
import { FONT, defaultPalette } from "./theme";
import type { Palette } from "./theme";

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

const legacyCloseColors = (dark: boolean) =>
  dark ? { fill: "#1e293b", ink: "#cbd5e1" } : { fill: "#f1f5f9", ink: "#475569" };

/** A round button with a cross, light on a light title bar or dark on a dark one. */
export const drawClose = (
  ctx: RecordingContext,
  box: Rect,
  dark: boolean | Palette = false,
): void => {
  const centerX = box.x + box.width / 2;
  const centerY = box.y + box.height / 2;
  ctx.beginGroup({ meta: { role: "button", label: "Close" } });
  ctx.beginPath();
  ctx.arc(centerX, centerY, box.width / 2, 0, Math.PI * 2);
  const colors =
    typeof dark === "boolean"
      ? legacyCloseColors(dark)
      : {
          fill: dark.hoverFill ?? dark.panel,
          ink: dark.hover,
        };
  ctx.fillStyle = colors.fill;
  ctx.fill();
  ctx.strokeStyle = colors.ink;
  if (typeof dark !== "boolean") {
    ctx.lineWidth = 1;
    ctx.stroke();
  }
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
const drawFrame = (
  ctx: RecordingContext,
  rect: Rect,
  { title, colors }: { title: string; colors: Palette },
): void => {
  ctx.translate(rect.x, rect.y - WINDOW_BAR);
  ctx.shadowColor = "rgba(15, 23, 42, 0.16)";
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.beginPath();
  ctx.roundRect(0, 0, rect.width, WINDOW_BAR, [10, 10, 0, 0]);
  ctx.fillStyle = colors.panel;
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.strokeStyle = colors.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(0.5, 0.5, rect.width - 1, WINDOW_BAR + rect.height - 1, 10);
  ctx.stroke();
  ctx.fillStyle = colors.border;
  ctx.fillRect(0, WINDOW_BAR - 1, rect.width, 1);
  ctx.font = `600 15px ${FONT}`;
  ctx.fillStyle = colors.text;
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
  colors?: () => Palette;
}): ComponentSpec<null> => {
  const { rect, colors = () => defaultPalette("light") } = options;
  const close = closeBox(WINDOW_BAR);
  return {
    id: options.id,
    state: null,
    meta: { role: "dialog", label: options.title, source: "window frame" },
    cursor: () => "default",
    draw: (ctx) => {
      const palette = colors();
      drawFrame(ctx, rect, { title: options.title, colors: palette });
      ctx.beginGroup({ id: "close" });
      drawClose(ctx, close, palette);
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
