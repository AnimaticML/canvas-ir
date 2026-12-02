import {
  createProgrammaticObservation,
  createProgrammaticScene,
} from "@canvas-ir/observation/programmatic";

export { request } from "@canvas-ir/observation/programmatic";

export const scene = createProgrammaticScene();

async function printObservation(): Promise<void> {
  const observer = createProgrammaticObservation(scene);
  try {
    const result = await observer.capture();
    if (result.status !== "ready") {
      throw new Error(result.status);
    }
    console.log({
      state: result.state,
      answers: result.answers,
      views: result.views.map(({ id }) => id),
    });
  } finally {
    observer.dispose();
  }
}

if (import.meta.main) {
  await printObservation();
}
