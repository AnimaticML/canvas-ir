import { Physics } from "@canvas-ir/physics";
import { SceneObserver } from "@canvas-ir/observation";
import { Execution, sourceTime } from "@canvas-ir/runtime";
import type { SourceRange } from "@canvas-ir/runtime";
import type { WorldSnapshot } from "@canvas-ir/world-document";
import { RecordingContext, Scene } from "canvas-ir";
import { AuthoringDocument } from "./authoring";
import { sources } from "./sources";

const palette = ["#1b5f79", "#c06040", "#655790"] as const;

const costumes: Readonly<Record<string, { width: number; height: number; paint: string }>> = {
  screen: { width: 135, height: 70, paint: palette[0] },
  ground: { width: 400, height: 20, paint: "#493f34" },
};

function cinemaScene(world: WorldSnapshot): Scene {
  const draw = new RecordingContext();
  for (const entity of world.entities.values()) {
    const { x, y } = entity.worldPosition;
    const costume = costumes[entity.kind] ?? { width: 18, height: 18, paint: "#ed9944" };
    draw.beginGroup({ id: entity.id });
    draw.fillStyle = costume.paint;
    draw.fillRect(x * 50, 200 - y * 50, costume.width, costume.height);
    draw.endGroup();
  }
  return new Scene(draw.getDocument());
}

function screenFill(world: WorldSnapshot, scene: Scene) {
  const screen = world.entities.get("screen");
  if (!screen?.resourceId || world.resources.get(screen.resourceId) !== "media:color-reel") {
    throw new Error("Missing color-reel provider");
  }
  const screenOp = scene.get(scene.groupOps("screen")[0] ?? "");
  if (screenOp?.kind !== "fill") {
    throw new Error("Expected a screen fill");
  }
  return screenOp;
}

function registerFilm(execution: Execution) {
  execution.addClock("screen");
  return execution.registerSampler("color-reel", "screen", {
    sample: ({ seconds }) => {
      const index = Math.floor(seconds * 24);
      const color =
        palette[((index % palette.length) + palette.length) % palette.length] ?? palette[0];
      return { index, color };
    },
  });
}

function registerPhysics(execution: Execution, scene: Scene) {
  const frequency = 60;
  const physics = new Physics(scene, { step: 1 / frequency });
  physics.add("floor", { type: "static" });
  physics.add("visitor");
  let steps = 0;
  let events = 0;
  execution.registerSimulation("planck", {
    hz: frequency,
    step: (_clock, dt) => {
      physics.step(dt);
      steps += 1;
    },
  });
  execution.schedule(0.25, () => {
    events += 1;
  });
  return () => ({ steps, events, visitor: scene.bounds("visitor") });
}

function cinemaObserver(world: WorldSnapshot, scene: Scene, execution: Execution) {
  return new SceneObserver(scene, {
    sources: sources(world),
    readState: () => ({
      instanceId: execution.id,
      occurrenceId: "cinema",
      coordinateSpace: "cinema-canvas",
      clocks: [execution.readClock(), execution.readClock("screen")],
      revision: 0,
    }),
  });
}

export function createCinema(source: string) {
  const document = new AuthoringDocument(source);
  const scene = cinemaScene(document.world);
  const screen = screenFill(document.world, scene);
  const execution = new Execution("cinema");
  const frame = registerFilm(execution);
  const stats = registerPhysics(execution, scene);
  const observer = cinemaObserver(document.world, scene, execution);
  return {
    execution,
    frame,
    stats,
    save: () => document.save(),
    sampleCut: (range: SourceRange, parentSeconds: number) => {
      const local = sourceTime(range, parentSeconds);
      return local === undefined ? undefined : frame(local);
    },
    updateScreen: () => {
      const result = frame();
      if (result.status === "ready") {
        scene.replace({ ...screen, paint: result.value.color });
      }
    },
    capture: () =>
      observer.capture({
        views: [{ id: "cinema", rect: { x: 0, y: 0, width: 400, height: 225 } }],
        queries: [
          { kind: "bounds", runtimeId: "visitor" },
          { kind: "bounds", runtimeId: "screen" },
        ],
      }),
    dispose: () => {
      observer.dispose();
      execution.dispose();
    },
  };
}
