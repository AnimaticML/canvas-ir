import type { BreakableBoard } from "@canvas-ir/world-example/breakable";

type Snapshot = ReturnType<BreakableBoard["read"]>;

interface Footprint {
  id: string;
  width: number;
  depth: number;
  position: { x: number; z?: number };
}

function footprint({ id, position, width, depth }: Footprint, fill: string): SVGRectElement {
  const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  rect.setAttribute("x", String(position.x - width / 2));
  rect.setAttribute("y", String(-(position.z ?? 0) - depth / 2));
  rect.setAttribute("width", String(width));
  rect.setAttribute("height", String(depth));
  rect.setAttribute("rx", "0.04");
  rect.setAttribute("fill", fill);
  rect.dataset.object = id;
  return rect;
}

export function drawBoard(svg: SVGSVGElement, { wall, tile, startZ, finishZ }: Snapshot): void {
  const z = wall.position.z ?? 0;
  const near = Math.min(startZ, z - wall.depth / 2) - 0.7;
  const far = finishZ + 0.7;
  svg.setAttribute(
    "viewBox",
    `${String(wall.position.x - wall.width / 2 - 0.65)} ${String(-far)} ${String(wall.width + 1.3)} ${String(far - near)}`,
  );
  svg.dataset.wall = wall.id;
  svg.dataset.state = wall.state;
  svg.dataset.threshold = String(wall.threshold);
  svg.replaceChildren(
    ...wall.segments.map((segment) => footprint(segment, "#d58b5b")),
    footprint({ ...tile, width: tile.size, depth: tile.size }, "#5bc8c3"),
  );
}

export function wallDetails({ wall }: Snapshot): string {
  const state = wall.state === "intact" ? "Intact" : "Broken";
  return `${wall.id} · ${state} · ${wall.peakImpulse.toFixed(2)} / ${wall.threshold.toFixed(2)} impulse`;
}
