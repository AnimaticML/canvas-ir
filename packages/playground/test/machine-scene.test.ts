import { expect, test } from "bun:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Scene } from "@babylonjs/core/scene";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import HavokPhysics from "@babylonjs/havok";
import { buildMachine } from "../src/machine";
import { machineDesign } from "../src/machine-design";
import { machineSource, readMachine } from "../src/machine-scene";

const fixture = await Bun.file(new URL("../fixtures/machine.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

test("the machine saves as a World file of placed, turned parts with bodies", () => {
  expect(machineSource(machineDesign())).toBe(fixture);
  expect(readMachine(fixture)).toEqual(machineDesign());
  expect(fixture).toContain('version="3"');
  expect(fixture).toContain('<entity id="domino3" kind="box" component="pin:box"');
});

function runFor(steps: number, design: ReturnType<typeof machineDesign>) {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.enablePhysics(new Vector3(0, -9.81, 0), new HavokPlugin(true, wasm));
  // The table the machine stands on.
  const table = CreateBox("table", { width: 40, height: 1, depth: 40 }, scene);
  table.position.y = -0.5;
  new PhysicsAggregate(table, PhysicsShapeType.BOX, { mass: 0, friction: 0.5 }, scene);
  const shadows = new ShadowGenerator(
    256,
    new DirectionalLight("sun", new Vector3(0, -1, 0), scene),
  );
  const target = new Vector3(2, 0, -1);
  const along = new Vector3(1, 0, 0);
  const machine = buildMachine(
    scene,
    shadows,
    { target, along, onArrive: () => undefined },
    design,
  );
  const start = machine.snapshot();
  machine.run();
  for (let step = 0; step < steps; step++) {
    scene.getPhysicsEngine()?._step(1 / 60);
    scene.onAfterPhysicsObservable.notifyObservers(scene);
  }
  const end = machine.snapshot();
  scene.dispose();
  engine.dispose();
  return { start, end };
}

test("the machine built from its file runs as the one designed in code", () => {
  const fromFile = runFor(240, readMachine(fixture));
  // Before a run the first ball is where the file places it, in the table's frame.
  expect(fromFile.start[0]?.[0]).toBeCloseTo(2 + 9.05, 6);
  expect(fromFile.start[0]?.[1]).toBeCloseTo(2.54, 6);
  // Four seconds in, it has rolled down the ramps.
  expect(fromFile.end[0]?.[1]).toBeLessThan(0.5);
  expect(fromFile.end).toEqual(runFor(240, machineDesign()).end);
});
