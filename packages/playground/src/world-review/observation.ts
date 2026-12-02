import { createProgrammaticObservation } from "@canvas-ir/observation/programmatic";
import { bindReview, frames, report, svgFrames } from "./ui";

export function mountObservation(): void {
  const observer = createProgrammaticObservation();
  async function inspect(): Promise<void> {
    const result = await observer.capture();
    if (result.status !== "ready") {
      throw new Error(`Observation: ${result.status}`);
    }
    frames(...svgFrames(result));
    const { state, stateToken, answers } = result;
    report({ state, stateToken, answers });
  }
  bindReview({ "inspect-views": null }, inspect);
}
