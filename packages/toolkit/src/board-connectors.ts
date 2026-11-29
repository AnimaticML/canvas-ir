// The connectors on a board: drawn from where their ends are into groups of their own, and drawn again whenever what
// they hold moves.
import type { JsonValue, Point, RecordingContext, Rect, Scene } from "canvas-ir";
import { drawArrow, drawRing } from "./connector-draw";
import { fromMeta, route, toMeta } from "./connectors";
import type { Connector, ConnectorStyle } from "./connectors";

/** What the connectors are drawn on: the board's scene, the boxes their ends hold, and its drawing into a group. */
export interface ConnectorHost {
  readonly scene: Scene;
  boxOf(key: string): Rect | null;
  drawGroup(
    id: string,
    draw: (c: RecordingContext) => void,
    meta?: Record<string, JsonValue>,
  ): void;
}

/** An end of a new connector: what it holds, if anything, and where it is. */
export interface NewEnd {
  readonly key: string | null;
  readonly point: Point;
}

const endOf = (end: NewEnd): Connector["from"] =>
  end.key ? { key: end.key, x: end.point.x, y: end.point.y } : { x: end.point.x, y: end.point.y };

/** Connectors on a board, by group id, with where each was last drawn, to tell when to draw it again. */
export class BoardConnectors {
  private readonly drawn = new Map<string, string>();

  private count = 0;

  constructor(private readonly host: ConnectorHost) {}

  has(id: string): boolean {
    return this.drawn.has(id);
  }

  clear(): void {
    this.drawn.clear();
  }

  /** Puts a new arrow on the board from one end to the other; returns its id. */
  connect(
    ends: { from: NewEnd; to: NewEnd },
    look: { color: string; style?: ConnectorStyle | undefined },
  ): string {
    const id = `drawn-arrow-${Date.now().toString(36)}-${String(this.count++)}`;
    this.draw(id, BoardConnectors.arrow(ends, look));
    return id;
  }

  /** A new arrow's connector, from one end to the other. */
  private static arrow(
    ends: { from: NewEnd; to: NewEnd },
    look: { color: string; style?: ConnectorStyle | undefined },
  ): Connector {
    return {
      kind: "arrow",
      from: endOf(ends.from),
      to: endOf(ends.to),
      bend: 0.12,
      color: look.color,
      seed: 1 + Math.floor(Math.random() * 1e6),
      ...(look.style ? { style: look.style } : {}),
    };
  }

  /** Draws a connector, from where its ends are now, into its group, and keeps it following what it holds. */
  draw(id: string, connector: Connector): void {
    if (connector.kind === "ring") {
      this.drawRing(id, connector);
      return;
    }
    const ends = route(connector, (key) => this.host.boxOf(key));
    const { from, to } = ends;
    const kept: Connector = {
      ...connector,
      from: { ...connector.from, x: from.x, y: from.y },
      to: { ...(connector.to ?? connector.from), x: to.x, y: to.y },
    };
    this.host.drawGroup(
      id,
      (ctx) => {
        drawArrow(ctx, ends, connector);
      },
      { connector: toMeta(kept) },
    );
    this.drawn.set(id, JSON.stringify([from, to]));
  }

  /** A ring goes around what it holds, or a fixed size around its point when it holds nothing. */
  private drawRing(id: string, connector: Connector): void {
    const { from } = connector;
    const box = from.key ? this.host.boxOf(from.key) : null;
    const bounds = box ?? { x: from.x - 75, y: from.y - 75, width: 150, height: 150 };
    const middle = { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    const kept: Connector = { ...connector, from: { ...from, ...middle } };
    this.host.drawGroup(
      id,
      (ctx) => {
        drawRing(ctx, bounds, connector);
      },
      { connector: toMeta(kept) },
    );
    this.drawn.set(id, JSON.stringify(bounds));
  }

  /** Starts following the connectors already in the scene, as after it was loaded. */
  adopt(): void {
    for (const group of this.host.scene.document.groups ?? []) {
      if (group.parent === undefined && fromMeta(group.meta)) {
        this.drawn.set(group.id, "");
      }
    }
    this.follow();
  }

  /** Where a connector's ends are now, as it was last drawn from: its ring's box, or its arrow's two ends. */
  private placeOf(connector: Connector): string | null {
    if (connector.kind !== "ring") {
      const { from, to } = route(connector, (key) => this.host.boxOf(key));
      return JSON.stringify([from, to]);
    }
    const box = connector.from.key ? this.host.boxOf(connector.from.key) : null;
    return box && JSON.stringify(box);
  }

  /** Draws again every connector whose ends moved; forgets the ones deleted. */
  follow(): void {
    for (const [id, last] of this.drawn) {
      const connector = fromMeta(this.host.scene.getGroup(id)?.meta);
      if (!connector) {
        this.drawn.delete(id);
        continue;
      }
      const place = this.placeOf(connector);
      if (place !== null && place !== last) {
        this.draw(id, connector);
      }
    }
  }

  /** A connector dragged as a whole: its loose ends go with it, and the held ones stay on what they hold. */
  moved(id: string, shift: Point): void {
    const connector = fromMeta(this.host.scene.getGroup(id)?.meta);
    if (!connector) {
      return;
    }
    const shifted = (end: Connector["from"]): Connector["from"] =>
      end.key ? end : { x: end.x + shift.x, y: end.y + shift.y };
    this.draw(id, {
      ...connector,
      from: shifted(connector.from),
      ...(connector.to ? { to: shifted(connector.to) } : {}),
    });
  }
}
