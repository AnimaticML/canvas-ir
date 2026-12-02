import { RecordingContext, Scene } from "canvas-ir";
import { SceneObserver } from "./index";
import type { ObservationRequest } from "./index";

export const request: ObservationRequest = {
  views: [
    { id: "wide", rect: { x: 0, y: 0, width: 80, height: 60 } },
    { id: "close", rect: { x: 25, y: 15, width: 30, height: 30 } },
  ],
  queries: [
    { kind: "pick", viewId: "wide", point: { x: 40, y: 30 } },
    { kind: "pick", viewId: "close", point: { x: 15, y: 15 } },
  ],
};

export function createProgrammaticScene(): Scene {
  const draw = new RecordingContext();
  draw.fillStyle = "#087";
  draw.fillRect(30, 20, 20, 20);
  return new Scene(draw.getDocument());
}

export function createProgrammaticObservation(scene = createProgrammaticScene()) {
  const observer = new SceneObserver(scene, {
    readState: () => ({
      instanceId: "programmatic-demo",
      occurrenceId: "wide",
      coordinateSpace: "canvas",
      clocks: [{ clockId: "world", seconds: 0 }],
      revision: 0,
    }),
  });
  return {
    capture: () => observer.capture(request),
    dispose: () => {
      observer.dispose();
    },
  };
}
