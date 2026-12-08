// Writes fixtures/board-profile.world: a small board in the canvas-ir.board@1
// profile used by the cross-editor tests. Run: bun scripts/board-fixture.ts
import { RecordingContext } from "canvas-ir";
import type { IRDocument } from "canvas-ir";
import { emptyLayout, saveBoardLayout } from "../src/world/board-layout";

function record(id: string, draw: (ctx: RecordingContext) => void, meta = {}): IRDocument {
  const ctx = new RecordingContext();
  ctx.beginGroup({ id, meta: { source: "drawn", ...meta } });
  draw(ctx);
  ctx.endGroup();
  return ctx.getDocument();
}

const note = record("note", (ctx) => {
  ctx.fillStyle = "#ffd75e";
  ctx.fillRect(120, 80, 160, 100);
});

const ink = record("ink", (ctx) => {
  ctx.strokeStyle = "#1f3b73";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(400, 120);
  ctx.bezierCurveTo(440, 60, 500, 180, 540, 120);
  ctx.stroke();
});

const arrow = record(
  "link",
  (ctx) => {
    ctx.strokeStyle = "#333333";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(296, 130);
    ctx.lineTo(384, 124);
    ctx.stroke();
  },
  {
    connector: {
      kind: "arrow",
      from: { key: "board:note", x: 296, y: 130 },
      to: { key: "board:ink", x: 384, y: 124 },
      bend: 0.1,
      color: "#333333",
      seed: 7,
    },
  },
);

const layout = emptyLayout();
layout.inventory = true;
layout.content.Badge = { x: 640, y: 80 };
layout.samples["sample:visits"] = {
  id: "sample:visits",
  component: "D3 chart",
  position: { x: 120, y: 260 },
  visits: [42, 51, 48, 63, 72, 69, 81, 77, 90, 86, 98, 104],
};
layout.drawings = [note, ink, arrow];
layout.preserved = {
  nodes: [
    { tag: "resource", id: "photo", props: { uri: "assets/missing-photo.png" } },
    {
      tag: "entity",
      id: "photo-frame",
      props: { kind: "image", resource: "photo", position: { x: 640, y: 260 } },
    },
  ],
};
await Bun.write(
  new URL("../fixtures/board-profile.world", import.meta.url),
  saveBoardLayout(layout),
);
