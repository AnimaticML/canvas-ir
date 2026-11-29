// Connectors: arrows that hold on to what they join. Each end is attached to something on the board (a note, a
// drawing, content, a window, an icon) or left loose at a point; when what an end holds moves, the arrow is drawn
// again from edge to edge, keeping its bow, its color and its hand-drawn wobble. A ring is a connector with one end:
// a loop drawn around what it holds, to point it out.
//
// Beside the hand-drawn look there is a clean one, for diagrams: an even line, straight, curved or in right angles, dashed
// or not, with a head (and a tail) open, filled or a dot, and its word as a label on the line.
//
// A connector keeps all it needs in its group's meta, so it is saved, exported and restored like any other drawing.
import type { JsonValue, Point, Rect } from "canvas-ir";

/**
 * One end: what it holds, by a key the board resolves to a box ("icon:map", "content:Badge", "window:table",
 * "board:<group id>"), and where it was last drawn, which is where a loose end stays and where an end whose thing is
 * gone is left.
 */
export interface End {
  readonly key?: string;
  readonly x: number;
  readonly y: number;
}

/** What an arrow ends in. */
export type ArrowEnd = "open" | "filled" | "dot" | "none";

export interface ConnectorStyle {
  /** Hand-drawn, wobbling and thick (the default), or clean: even and thin, for diagrams. */
  readonly look?: "hand" | "clean";
  /** A bowed curve (the default), a straight line, or right angles with rounded corners. */
  readonly path?: "curve" | "straight" | "elbow";
  /** Line width; 7 by hand, 2 clean. */
  readonly width?: number;
  /** Dashes and gaps, as for `setLineDash`. */
  readonly dash?: readonly number[];
  /** What the arrow ends in at `to`: open by default. */
  readonly head?: ArrowEnd;
  /** What it ends in at `from`: nothing by default. */
  readonly tail?: ArrowEnd;
  /** How far from a held thing's edge an end stops; 16 by hand, 6 clean. */
  readonly gap?: number;
  /** The word's size in pixels; 34 by hand, 13 clean. */
  readonly labelSize?: number;
  readonly labelColor?: string;
  /** Behind a clean label, which sits on the line: white by default. */
  readonly labelBackground?: string;
}

export interface Connector {
  readonly kind: "arrow" | "ring";
  readonly from: End;
  /** The arrow's head; a ring has none. */
  readonly to?: End;
  /** How far the arrow bows to its left, as a share of its length; negative bows it right. */
  readonly bend: number;
  readonly color: string;
  /** A word written on the bow. */
  readonly word?: string;
  /** Seeds the wobble, so an arrow is drawn the same way each time. */
  readonly seed: number;
  /** How it looks; omitted, hand-drawn. */
  readonly style?: ConnectorStyle;
}

export const clean = (connector: { style?: ConnectorStyle }): boolean =>
  connector.style?.look === "clean";

/** How far from an attached thing's edge an end stops. */
const GAP = 16;

const gapOf = (connector: { style?: ConnectorStyle }): number =>
  connector.style?.gap ?? (clean(connector) ? 6 : GAP);

/** Where a line from inside a box toward `toward` leaves the box, `gap` past its edge. */
export const edgePoint = (box: Rect, toward: Point, gap = GAP): Point => {
  const middle = center(box);
  const dx = toward.x - middle.x;
  const dy = toward.y - middle.y;
  if (dx === 0 && dy === 0) {
    return middle;
  }
  // The share of the way to `toward` at which the line crosses the nearer of the box's sides.
  const shareX = dx === 0 ? Infinity : box.width / 2 / Math.abs(dx);
  const shareY = dy === 0 ? Infinity : box.height / 2 / Math.abs(dy);
  const share = Math.min(shareX, shareY);
  const length = Math.hypot(dx, dy);
  return {
    x: middle.x + dx * share + (dx / length) * gap,
    y: middle.y + dy * share + (dy / length) * gap,
  };
};

function center(box: Rect): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The control point that bows a line from `from` to `to` to its left by `bend` of its length. */
const bow = (from: Point, to: Point, bend: number): Point => {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  return { x: from.x + dx / 2 - dy * bend, y: from.y + dy / 2 + dx * bend };
};

/** Where an arrow's ends are drawn, and for a right-angled one whether it leaves across. */
export interface ArrowEnds {
  readonly from: Point;
  readonly to: Point;
  readonly across?: boolean;
}

/** An arrow's two ends with the boxes of what they hold (null when loose or gone), and their middles. */
interface Held {
  readonly boxFrom: Rect | null;
  readonly boxTo: Rect | null;
  readonly from: Point;
  readonly to: Point;
}

const held = (connector: Connector, boxOf: (key: string) => Rect | null): Held => {
  const boxFrom = connector.from.key ? boxOf(connector.from.key) : null;
  const boxTo = connector.to?.key ? boxOf(connector.to.key) : null;
  const from = boxFrom ? center(boxFrom) : connector.from;
  const to = boxTo ? center(boxTo) : (connector.to ?? connector.from);
  return { boxFrom, boxTo, from, to };
};

/** The middle of a box's side facing `toward`, `gap` out, on the axis the arrow leaves along. */
const sideFacing = (
  box: Rect,
  toward: Point,
  leave: { readonly across: boolean; readonly gap: number },
): Point => {
  const point = center(box);
  const { gap } = leave;
  if (leave.across) {
    return { x: toward.x > point.x ? box.x + box.width + gap : box.x - gap, y: point.y };
  }
  return { x: point.x, y: toward.y > point.y ? box.y + box.height + gap : box.y - gap };
};

/** Each end leaves the middle of the side facing the other, along whichever axis they are further apart on. */
const elbowEnds = (ends: Held, gap: number): ArrowEnds => {
  const across = Math.abs(ends.to.x - ends.from.x) >= Math.abs(ends.to.y - ends.from.y);
  const leave = { across, gap };
  return {
    from: ends.boxFrom ? sideFacing(ends.boxFrom, ends.to, leave) : ends.from,
    to: ends.boxTo ? sideFacing(ends.boxTo, ends.from, leave) : ends.to,
    across,
  };
};

/**
 * Where an arrow's ends are drawn: each attached end on its thing's edge, facing the other end along the bow, and a
 * loose one where it is. `boxOf` gives an attached thing's box, or null when it isn't on the board now.
 */
export const route = (connector: Connector, boxOf: (key: string) => Rect | null): ArrowEnds => {
  const ends = held(connector, boxOf);
  const gap = gapOf(connector);
  const path = connector.style?.path ?? "curve";
  if (path === "elbow") {
    return elbowEnds(ends, gap);
  }
  // The bow's control point, from the middles: each end leaves its box toward it, so the curve meets the edge square on.
  const control = bow(ends.from, ends.to, path === "straight" ? 0 : connector.bend);
  return {
    from: ends.boxFrom ? edgePoint(ends.boxFrom, control, gap) : ends.from,
    to: ends.boxTo ? edgePoint(ends.boxTo, control, gap) : ends.to,
  };
};

/** The line an arrow is drawn along, where its word goes, and the direction it arrives at each end. */
export interface ArrowPath {
  /** A quadratic curve's control point, or null for a polyline through `points`. */
  readonly curve: Point | null;
  readonly points: readonly Point[];
  readonly middle: Point;
  readonly headAngle: number;
  readonly tailAngle: number;
}

/**
 * The corners of a right-angled path from `from` to `to`, leaving across (horizontally) or down, and turning halfway.
 * Unsaid, along the axis they are further apart on.
 */
const elbow = (ends: ArrowEnds): readonly [Point, Point, Point, Point] => {
  const { from, to } = ends;
  if (ends.across ?? Math.abs(to.x - from.x) >= Math.abs(to.y - from.y)) {
    const middleX = (from.x + to.x) / 2;
    return [from, { x: middleX, y: from.y }, { x: middleX, y: to.y }, to];
  }
  const middleY = (from.y + to.y) / 2;
  return [from, { x: from.x, y: middleY }, { x: to.x, y: middleY }, to];
};

const same = (first: Point, second: Point): boolean => first.x === second.x && first.y === second.y;

const angleFrom = (from: Point, to: Point): number => Math.atan2(to.y - from.y, to.x - from.x);

const elbowPath = (ends: ArrowEnds): ArrowPath => {
  const points = elbow(ends);
  const [start, turn, back, end] = points;
  // Degenerate legs (ends level with each other) fall back to the next point that differs.
  const beforeEnd = same(back, end) ? turn : back;
  const afterStart = same(turn, start) ? back : turn;
  return {
    curve: null,
    points,
    middle: { x: (turn.x + back.x) / 2, y: (turn.y + back.y) / 2 },
    headAngle: angleFrom(beforeEnd, end),
    tailAngle: angleFrom(afterStart, start),
  };
};

const straightPath = (ends: ArrowEnds): ArrowPath => {
  const { from, to } = ends;
  const angle = angleFrom(from, to);
  return {
    curve: null,
    points: [from, to],
    middle: { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 },
    headAngle: angle,
    tailAngle: angle + Math.PI,
  };
};

const curvedPath = (ends: ArrowEnds, bend: number): ArrowPath => {
  const { from, to } = ends;
  const control = bow(from, to, bend);
  return {
    curve: control,
    points: [from, to],
    middle: { x: (from.x + 2 * control.x + to.x) / 4, y: (from.y + 2 * control.y + to.y) / 4 },
    headAngle: angleFrom(control, to),
    tailAngle: angleFrom(control, from),
  };
};

/** The line an arrow is drawn along between its ends (as `route` gives them). */
export const arrowPath = (
  ends: ArrowEnds,
  connector: Pick<Connector, "bend" | "style">,
): ArrowPath => {
  const path = connector.style?.path ?? "curve";
  if (path === "elbow") {
    return elbowPath(ends);
  }
  return path === "straight" ? straightPath(ends) : curvedPath(ends, connector.bend);
};

export const toMeta = (connector: Connector): JsonValue =>
  JSON.parse(JSON.stringify(connector)) as JsonValue;

type JsonRecord = { readonly [key: string]: JsonValue };

const isRecord = (value: JsonValue | undefined): value is JsonRecord =>
  !!value && typeof value === "object" && !Array.isArray(value);

/** The connector kept in a group's meta, if it holds one. */
export const fromMeta = (meta: JsonRecord | undefined): Connector | null => {
  const value = meta?.["connector"];
  if (!isRecord(value) || (value["kind"] !== "arrow" && value["kind"] !== "ring")) {
    return null;
  }
  const from = value["from"];
  return isRecord(from) && typeof from["x"] === "number" ? (value as unknown as Connector) : null;
};
