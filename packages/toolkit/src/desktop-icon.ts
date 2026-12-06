// Drawing a desktop icon: its tile, lifted while hovered, its picture, its name wrapped under it, and a dot when its
// window is open.
import type { ComponentUi, Matrix2D, Point, RecordingContext } from "canvas-ir";
import { FONT } from "./controls";
import type { Palette } from "./controls";

export interface DesktopIcon {
  readonly id: string;
  readonly name: string;
  /** The tile's top left corner on the board, before any move the host kept. */
  readonly x: number;
  readonly y: number;
  /** A slight turn, in degrees, for tiles that should look scattered rather than laid out. */
  readonly tilt?: number;
  /** The tile's color. */
  readonly tint?: string;
  /** Whether its window is open now. Without it the icon is an action, and pressing it calls `show`. */
  readonly open?: () => boolean;
  /** Opens its window (or does its action). */
  readonly show: () => void;
  /** Closes its window. */
  readonly hide?: () => void;
  /** Draws its picture inside the tile, in the tile's coordinates (0 to `size`). */
  readonly draw?: (c: RecordingContext, ui: ComponentUi) => void;
}

/** How an icon is drawn now. */
export interface IconLook {
  /** The tile's top left corner. */
  readonly at: Point;
  readonly size: number;
  /** How wide a name may be before it wraps. */
  readonly labelWidth: number;
  readonly colors: Palette;
  /** The name's color; default the palette's text. */
  readonly ink: string | undefined;
  readonly view: ComponentUi;
}

/** A turn by `degrees` about `center`. */
export const iconTurn = (degrees: number, center: Point): Matrix2D => {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    a: cos,
    b: sin,
    c: -sin,
    d: cos,
    e: center.x - cos * center.x + sin * center.y,
    f: center.y - sin * center.x - cos * center.y,
  };
};

const drawTile = (ctx: RecordingContext, icon: DesktopIcon, look: IconLook): void => {
  const { size, view, colors } = look;
  ctx.shadowColor = "rgba(15, 23, 42, 0.18)";
  ctx.shadowBlur = view.hovered ? 26 : 14;
  ctx.shadowOffsetY = view.hovered ? 8 : 4;
  ctx.beginPath();
  ctx.roundRect(0, 0, size, size, size * 0.19);
  ctx.fillStyle = icon.tint ?? colors.panel;
  ctx.fill();
  ctx.shadowColor = "transparent";
  if (view.hovered || view.focused) {
    const inset = Math.min(3, size / 4);
    const inner = size - inset * 2;
    ctx.beginPath();
    ctx.roundRect(inset, inset, inner, inner, Math.max(0, size * 0.19 - inset));
    ctx.lineWidth = inset * 2;
    ctx.strokeStyle = colors.panel;
    ctx.stroke();
    ctx.lineWidth = inset;
    ctx.strokeStyle = colors.accent;
    ctx.stroke();
  }
};

/** A name's lines, each no wider than `width`. */
const wrapName = (ctx: RecordingContext, name: string, width: number): string[] => {
  const lines: string[] = [];
  for (const word of name.split(" ")) {
    const last = lines.at(-1);
    const line = last === undefined ? word : `${last} ${word}`;
    if (last !== undefined && ctx.measureText(line).width <= width) {
      lines[lines.length - 1] = line;
    } else {
      lines.push(word);
    }
  }
  return lines;
};

/** The name, wrapped to the space between icons; gives how many lines it took. */
const drawName = (ctx: RecordingContext, name: string, look: IconLook): number => {
  const { size } = look;
  ctx.font = `600 ${String(Math.round(size * 0.147))}px ${FONT}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = look.ink ?? look.colors.text;
  const lines = wrapName(ctx, name, look.labelWidth);
  lines.forEach((line, i) => {
    ctx.fillText(line, size / 2, size + 12 + i * lineHeightOf(size));
  });
  ctx.textAlign = "start";
  return lines.length;
};

const lineHeightOf = (size: number): number => Math.round(size * 0.173);

export const drawIcon = (ctx: RecordingContext, icon: DesktopIcon, look: IconLook): void => {
  const { size, view } = look;
  const lift = !view.pressed && view.hovered ? 4 : 0;
  ctx.translate(look.at.x, look.at.y - lift);
  drawTile(ctx, icon, look);
  if (icon.draw) {
    ctx.save();
    icon.draw(ctx, view);
    ctx.restore();
  }
  const lines = drawName(ctx, icon.name, look);
  // An open window shows as a dot under the name, as a dock does.
  if (icon.open?.()) {
    ctx.beginPath();
    ctx.arc(size / 2, size + 30 + lines * lineHeightOf(size), 5, 0, Math.PI * 2);
    ctx.fillStyle = look.ink ?? look.colors.accent;
    ctx.fill();
  }
};
