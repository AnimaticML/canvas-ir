import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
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

const source = await fetch("/interview.world");
if (!source.ok) {
  throw new Error(`Unable to load the interview document (${String(source.status)})`);
}
const interview = new DepthInterview(await source.text());
try {
  interview.execution.advanceTo(0.6);
  showPair(interview, "before");
  interview.moveCamera("camera-a", { x: -1.25, y: 1.5, z: 1.5 });
  showPair(interview, "after");
} finally {
  interview.dispose();
}
