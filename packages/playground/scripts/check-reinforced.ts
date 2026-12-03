import source from "@canvas-ir/world-example/reinforced.world" with { type: "text" };
import type { FrameLocator } from "playwright-core";

export async function openReinforced(frame: FrameLocator): Promise<void> {
  await frame.getByLabel("Open .world").setInputFiles({
    name: "reinforced.world",
    mimeType: "text/plain",
    buffer: Buffer.from(source),
  });
  await reinforcedWall(frame).waitFor();
}

export function reinforcedWall(frame: FrameLocator) {
  return frame.locator(
    '#corridor[data-wall="clay-screen"][data-threshold="10"][data-state="intact"]',
  );
}
