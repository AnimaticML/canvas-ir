// A desktop on the board: icons that open and close windows, and the frames those windows wear.
//
// `Desktop` keeps icons as components (on the cards' layer, so they zoom with the board but are never part of the
// drawing). Pressing one opens its window, or closes it when it is open, and a dot under its name shows it open, as a
// dock does; one without a window is an action. Dragged, an icon moves, and the host is told where it was put, to keep.
// What an icon shows inside its tile, and what opening it does, is the host's.
//
// `Windows` (windows.ts) puts frames around what the windows hold.
import type { ComponentHandle, ComponentSpec, Components, Point, Rect, Scene } from "canvas-ir";
import type { Palette } from "./controls";
import { drawIcon, iconTurn } from "./desktop-icon";
import type { DesktopIcon } from "./desktop-icon";
import { present } from "./nth";

export { Windows } from "./windows";

export type { FramedWindow, WindowsOptions } from "./windows";

export type { DesktopIcon } from "./desktop-icon";

export interface DesktopOptions {
  /** Where the icons are mounted, and the scene that holds them: the cards' layer. */
  readonly layer: { readonly components: Components; readonly scene: Scene };
  readonly colors: () => Palette;
  /** A tile's side in world units. Default 150. */
  readonly size?: number;
  /** How wide a name may be before it wraps. Default 220. */
  readonly labelWidth?: number;
  /** The name's color; default the palette's text. A light board in dark mode keeps dark ink. */
  readonly ink?: string;
  /** Prefixes an icon's id to make its group's. Default "icon-". */
  readonly prefix?: string;
  /** Where icons were moved to, by id, as the host kept them. */
  readonly moved?: Readonly<Record<string, Point>>;
  /** An icon was dragged and let go here: the host keeps it. */
  readonly onMoved?: (id: string, at: Point) => void;
  /** An icon's window was opened or closed by its icon: the host places it, flies to it, logs. */
  readonly onToggle?: (id: string, opened: boolean) => void;
  /** Something changed that needs drawing. */
  readonly redraw: () => void;
}

export class Desktop {
  private readonly icons = new Map<string, DesktopIcon>();

  private readonly at = new Map<string, Point>();

  private readonly size: number;

  private readonly prefix: string;

  constructor(private readonly options: DesktopOptions) {
    this.size = options.size ?? 150;
    this.prefix = options.prefix ?? "icon-";
  }

  /** The group an icon is drawn in. */
  groupOf(id: string): string {
    return `${this.prefix}${id}`;
  }

  /** Which icon a group is, if any: for a hit test's groups. */
  iconOf(group: string): string | null {
    return group.startsWith(this.prefix) && this.icons.has(group.slice(this.prefix.length))
      ? group.slice(this.prefix.length)
      : null;
  }

  /** Where an icon's tile is now. */
  position(id: string): Point | undefined {
    return this.at.get(id);
  }

  /** The icon's box on the board, its name included, or null when it isn't there. */
  boxOf(id: string): Rect | null {
    const text = this.groupOf(id);
    return this.options.layer.scene.getGroup(text)
      ? (this.options.layer.scene.bounds(text) ?? null)
      : null;
  }

  add(icon: DesktopIcon): void {
    this.remove(icon.id);
    this.icons.set(icon.id, icon);
    this.at.set(icon.id, this.options.moved?.[icon.id] ?? { x: icon.x, y: icon.y });
    this.options.layer.components.mount(this.spec(icon));
  }

  remove(id: string): void {
    if (!this.icons.delete(id)) {
      return;
    }
    this.at.delete(id);
    this.options.layer.components.unmount(this.groupOf(id));
  }

  /** Opens an icon's window, or closes it when it is open; an action icon just acts. */
  toggle(id: string): void {
    const icon = this.icons.get(id);
    if (!icon) {
      return;
    }
    const opened = !(icon.open?.() ?? false);
    if (opened) {
      icon.show();
    } else {
      icon.hide?.();
    }
    if (icon.open) {
      this.options.onToggle?.(id, opened);
    }
    this.refresh();
    this.options.redraw();
  }

  /** Draws the icons again, so each shows whether its window is open. */
  refresh(): void {
    for (const id of this.icons.keys()) {
      this.options.layer.components.get(this.groupOf(id))?.redraw();
    }
  }

  /** Puts every icon back where the host first placed it. */
  reset(): void {
    for (const icon of [...this.icons.values()]) {
      this.options.layer.components.unmount(this.groupOf(icon.id));
      this.at.set(icon.id, { x: icon.x, y: icon.y });
      this.options.layer.components.mount(this.spec(icon));
    }
    this.options.redraw();
  }

  private spec(icon: DesktopIcon): ComponentSpec<null> {
    const at = present(this.at.get(icon.id), "icon position");
    const id = icon.id;
    const drag = this.iconDrag(id);
    return {
      id: this.groupOf(id),
      state: null,
      transform: iconTurn(icon.tilt ?? 0, { x: at.x + this.size / 2, y: at.y + this.size / 2 }),
      meta: { role: "button", label: icon.open ? `Open or close ${icon.name}` : icon.name },
      cursor: "pointer",
      draw: (ctx, _unused, view) => {
        const { labelWidth = 220, ink } = this.options;
        drawIcon(ctx, icon, {
          at,
          size: this.size,
          labelWidth,
          colors: this.options.colors(),
          ink,
          view,
        });
      },
      on: {
        click: (event) => {
          event.stopPropagation();
          this.toggle(id);
        },
        keydown: (event) => {
          const key = (event.input as { key: string }).key;
          if (key === "Enter" || key === " ") {
            this.toggle(id);
          }
        },
        ...drag,
      },
    };
  }

  /** Dragged, an icon moves, as on a desktop; it doesn't open its window. Let go, the host is told where it is. */
  private iconDrag(id: string): NonNullable<ComponentSpec<null>["on"]> {
    let dragged: Point | null = null;
    return {
      dragstart: (event) => {
        event.stopPropagation();
        dragged = { x: 0, y: 0 };
      },
      drag: (event, self: ComponentHandle<null>) => {
        event.stopPropagation();
        if (!event.total || !dragged) {
          return;
        }
        const { x, y } = event.total;
        this.options.layer.components.move(self.id, {
          a: 1,
          b: 0,
          c: 0,
          d: 1,
          e: x - dragged.x,
          f: y - dragged.y,
        });
        dragged = { x, y };
        this.options.redraw();
      },
      dragend: (event) => {
        event.stopPropagation();
        const was = this.at.get(id);
        if (!dragged || !was) {
          return;
        }
        const to = { x: was.x + dragged.x, y: was.y + dragged.y };
        dragged = null;
        this.at.set(id, to);
        this.options.onMoved?.(id, to);
      },
    };
  }
}
