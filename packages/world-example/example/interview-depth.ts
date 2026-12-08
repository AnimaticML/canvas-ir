import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { openSequenceSource } from "../src/sequence";
import { DepthInterview, interviewViewport } from "../src/interview-depth";

const shots = [
  { occurrenceId: "shot", parentSeconds: 0.6, entityId: "guest" },
  { occurrenceId: "reverse-shot", parentSeconds: 5.1, entityId: "guest" },
] as const;

function showPair(interview: DepthInterview, id: string): void {
  const row = document.getElementById(id);
  if (!row) {
    throw new Error(`Missing view row "${id}"`);
  }
  const renderer = new SVGRenderer();
  renderer.setSize(interviewViewport.width, interviewViewport.height);
  for (const shot of shots) {
    const result = interview.capture(shot, (scene, camera) => {
      renderer.render(scene, camera);
    });
    if (result.status !== "ready" || result.pickedSource?.kind !== "authored") {
      throw new Error(`Unable to pick the subject in "${shot.occurrenceId}"`);
    }
    const frame = document.createElement("figure");
    const caption = document.createElement("figcaption");
    const width = result.bounds.width.toFixed(1);
    const height = result.bounds.height.toFixed(1);
    caption.textContent = `${result.cameraId} · ${result.pickedSource.objectId} · ${width} × ${height} px`;
    frame.append(renderer.domElement.cloneNode(true), caption);
    row.append(frame);
  }
}

async function load(path: string): Promise<string> {
  const response = await fetch(path);
  if (!response.ok) {
    throw new Error(`Unable to load ${path} (${String(response.status)})`);
  }
  return response.text();
}

const [world, sequence] = await Promise.all([
  load("/interview.world"),
  load("/interview.sequence"),
]);

const interview = new DepthInterview(world, openSequenceSource(sequence));
try {
  interview.execution.advanceTo(0.6);
  showPair(interview, "before");
  interview.moveCamera("camera-a", { x: -1.25, y: 1.5, z: 1.5 });
  showPair(interview, "after");
} finally {
  interview.dispose();
}
