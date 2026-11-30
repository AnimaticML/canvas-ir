import { Physics } from "@canvas-ir/physics";
import { RecordingContext, Scene } from "canvas-ir";
import { Execution } from "@canvas-ir/runtime";

export function fallingBox(id = "falling-box") {
  const draw = new RecordingContext();
  draw.beginGroup({ id: "ground" });
  draw.fillRect(0, 300, 400, 20);
  draw.endGroup();
  draw.beginGroup({ id: "box" });
  draw.fillRect(90, 90, 20, 20);
  draw.endGroup();
  const scene = new Scene(draw.getDocument());
  const frequency = 60;
  const physics = new Physics(scene, { step: 1 / frequency });
  physics.add("ground", { type: "static" });
  physics.add("box");
  const execution = new Execution(id);
  let steps = 0;
  let contacts = 0;
  const stop = physics.onContact(() => {
    contacts += 1;
  });
  execution.registerSimulation("planck", {
    hz: frequency,
    step: (_clock, dt) => {
      physics.step(dt);
      steps += 1;
    },
    dispose: stop,
  });
  return { execution, scene, stats: () => ({ steps, contacts, box: scene.bounds("box") }) };
}

if (import.meta.main) {
  const world = fallingBox();
  world.execution.addClock("screen", { rate: 2 });
  const image = world.execution.registerSampler("film", "screen", {
    sample: ({ seconds }) => Math.floor(seconds * 24),
  });
  world.execution.advanceTo(1);
  world.execution.setPaused("screen", true);
  world.execution.advanceTo(2);
  console.log({ world: world.execution.readClock(), screen: image(), ...world.stats() });
  world.execution.dispose();
}
