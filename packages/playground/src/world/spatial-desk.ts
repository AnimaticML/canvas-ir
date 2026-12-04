import { RecordingContext } from "canvas-ir";
import type { RecordingContextOptions } from "canvas-ir";
import { emptyLayout } from "./board-state";
import type { Layout } from "./board-state";
import { workPlacement } from "./work-placement";

interface FixtureWork {
  readonly title: string;
  readonly type: string;
  readonly href: string;
}

const works = new Map<string, FixtureWork>([
  ["pelican-ride", { title: "Pelican Ride", type: "Game", href: "./game.html" }],
  [
    "breakable-wall",
    { title: "Breakable Wall", type: "Physics simulation", href: "./breakable.html" },
  ],
  ["lighting", { title: "Lighting Study", type: "3D scene", href: "./lighting.html" }],
]);

export function fixtureWorkChoices() {
  return Array.from(works, ([id, { title, type }]) => ({ id, title, type }));
}

export function resolveFixtureWork(target: string): FixtureWork | undefined {
  return works.get(target);
}

const areas = [
  { id: "desk-motion", title: "Motion studies", x: 0, color: "#275b4b" },
  { id: "desk-scenes", title: "Scene studies", x: 352, color: "#584982" },
];

function drawArea(
  { id, title, x, color }: (typeof areas)[number],
  options: RecordingContextOptions,
) {
  const drawing = new RecordingContext(options);
  drawing.beginGroup({ id, meta: { source: "drawn", role: "img", label: title } });
  drawing.strokeStyle = color;
  drawing.lineWidth = 3;
  drawing.beginPath();
  drawing.roundRect(x, 0, 320, 370, 16);
  drawing.stroke();
  drawing.fillStyle = color;
  drawing.font = "700 33px system-ui";
  drawing.textBaseline = "top";
  drawing.fillText(title, x + 22, 22);
  drawing.endGroup();
  return drawing.getDocument();
}

export function spatialDesk(options: RecordingContextOptions = {}): Layout {
  const layout = emptyLayout();
  layout.inventory = true;
  layout.drawings = areas.map((area) => drawArea(area, options));
  layout.works = {
    "work:ride": workPlacement("work:ride", { x: 22, y: 86 }, "pelican-ride"),
    "work:breakable": workPlacement("work:breakable", { x: 22, y: 166 }, "breakable-wall"),
    "work:lighting": workPlacement("work:lighting", { x: 374, y: 86 }, "lighting"),
    "work:ride-reference": workPlacement("work:ride-reference", { x: 374, y: 270 }, "pelican-ride"),
  };
  return layout;
}
