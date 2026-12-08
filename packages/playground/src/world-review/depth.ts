import interviewSource from "@canvas-ir/world-document/interview.world" with { type: "text" };
import sequenceSource from "@canvas-ir/world-example/interview.sequence" with { type: "text" };
import { DepthInterview, interviewViewport } from "@canvas-ir/world-example/depth";
import { openSequenceSource } from "@canvas-ir/world-example/sequence";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { bindReview, figure, frames, report } from "./ui";

const shots = [
  { occurrenceId: "shot", parentSeconds: 0.6, entityId: "guest" },
  { occurrenceId: "reverse-shot", parentSeconds: 5.1, entityId: "guest" },
] as const;

export function mountDepth(): void {
  const interview = new DepthInterview(interviewSource, openSequenceSource(sequenceSource));
  const renderer = new SVGRenderer();
  renderer.setSize(interviewViewport.width, interviewViewport.height);
  interview.execution.advanceTo(0.6);

  function capture(shot: (typeof shots)[number]) {
    const result = interview.capture(shot, (scene, camera) => {
      renderer.render(scene, camera);
    });
    if (result.status !== "ready" || result.pickedSource?.kind !== "authored") {
      throw new Error(`No authored subject in ${shot.occurrenceId}`);
    }
    const { cameraId, state, pickedSource, bounds } = result;
    const size = `${bounds.width.toFixed(1)} × ${bounds.height.toFixed(1)} px`;
    const image = renderer.domElement.cloneNode(true);
    if (!(image instanceof SVGElement)) {
      throw new Error("Expected an SVG camera frame");
    }
    const title = `${cameraId} · ${pickedSource.objectId} · ${size}`;
    return { frame: figure(image, title), details: { cameraId, state, pickedSource, bounds } };
  }

  bindReview(
    {
      "move-camera": () => {
        interview.moveCamera("camera-a", { x: -1.25, y: 1.5, z: 1.5 });
      },
      "undo-camera": () => {
        interview.undo();
      },
    },
    () => {
      const views = shots.map(capture);
      frames(...views.map(({ frame }) => frame));
      report({ views: views.map(({ details }) => details) });
    },
  );
}
