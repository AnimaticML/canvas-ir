// A Goldberg machine on the table: a ball waits at the top of a tower behind a gate; opened, it rolls down two ramps,
// knocks over a curving line of dominoes, and the last domino pushes a second ball across the table onto an icon on the
// desk, which it presses, as a finger would. Everything in it is a Havok body, stepped at a fixed rate (see `fixedSteps`),
// so a run can be played again from the same start and, if the engine is repeatable, end the same way.
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import type { Scene } from "@babylonjs/core/scene";
import { machineDesign } from "./machine-design";
import type { MachineDesign, MachinePart } from "./machine-design";

/** Physics steps per second while the machine runs: fixed, whatever the screen's frame rate, so a run repeats. */
const STEPS_PER_SECOND = 60;

/** Steps physics at a fixed rate from now on, `STEPS_PER_SECOND` a second of time passed, however often frames come. */
export const fixedSteps = (scene: Scene): void =>
  scene.getPhysicsEngine()?.setSubTimeStep(1000 / STEPS_PER_SECOND);

export interface MachineOptions {
  /** Where the target is in the room: the middle of the icon the last ball presses, on the table (y = 0). */
  readonly target: Vector3;
  /** Which way along the table the machine stretches from the target, a unit vector on the table. */
  readonly along: Vector3;
  /** Called once a run's last ball reaches the target. */
  readonly onArrive: () => void;
  /** Called with a line for the status, as the run goes. */
  readonly onEvent?: (text: string) => void;
  /** Called with each moving part as it is made, to be picked up and thrown like anything else, and again as it goes. */
  readonly onPart?: (mesh: Mesh, body: PhysicsAggregate) => void;
  readonly onPartGone?: (mesh: Mesh) => void;
}

/** Where every moving part is: to tell whether two runs ended the same way. */
export type Snapshot = readonly (readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
])[];

export interface Machine {
  /** Opens the gate: the ball rolls. Starts from the beginning, setting everything back first if it ran before. */
  run(): void;
  /** Puts every part back where it started, the gate closed. */
  reset(): void;
  /** Whether a run is going, and how many physics steps it has taken. */
  readonly running: boolean;
  readonly steps: number;
  /** Where the moving parts are now, as position and rotation quaternions. */
  snapshot(): Snapshot;
  /** The middle of the machine, for the camera to look at, and how big it is. */
  readonly center: Vector3;
  readonly size: number;
  /** Calls back after the step `step` of the next run, with where everything is then. */
  after(step: number, then: (s: Snapshot) => void): void;
  readonly meshes: readonly Mesh[];
}

const color = (scene: Scene, name: string, hex: string): StandardMaterial => {
  const m = new StandardMaterial(`machine/${name}`, scene);
  m.diffuseColor = Color3.FromHexString(hex);
  m.specularColor = new Color3(0.15, 0.15, 0.15);
  return m;
};

const SHAPES = {
  box: PhysicsShapeType.BOX,
  sphere: PhysicsShapeType.SPHERE,
  capsule: PhysicsShapeType.CAPSULE,
  hull: PhysicsShapeType.CONVEX_HULL,
  outline: PhysicsShapeType.MESH,
} as const;

/** A part's mesh, at the origin: a box, a ball or a post. */
const meshOf = (part: MachinePart, scene: Scene): Mesh => {
  const name = `machine/${part.id}`;
  if (part.kind === "ball") {
    return CreateSphere(name, { diameter: (part.radius ?? 0.2) * 2, segments: 20 }, scene);
  }
  if (part.kind === "post") {
    return CreateCylinder(
      name,
      { height: part.height ?? 1, diameter: part.diameter ?? 0.07 },
      scene,
    );
  }
  const { x: width, y: height, z: depth } = part.extent ?? { x: 1, y: 1, z: 1 };
  return CreateBox(name, { width, height, depth }, scene);
};

/** The machine's moving parts and the gate are made again for every run; the rest once. */
const remade = (part: MachinePart): boolean => part.kind === "gate" || (part.body?.mass ?? 0) > 0;

export const buildMachine = (
  scene: Scene,
  shadows: ShadowGenerator,
  o: MachineOptions,
  design: MachineDesign = machineDesign(),
): Machine => {
  // The machine's own frame (x along the table away from the target, y up, z across) turned onto the table.
  const u = o.along.normalizeToNew();
  const frame = Quaternion.RotationYawPitchRoll(Math.atan2(-u.z, u.x), 0, 0);
  const at = (p: { x: number; y: number; z: number }): Vector3 =>
    new Vector3(p.x, p.y, p.z).rotateByQuaternionToRef(frame, new Vector3()).addInPlace(o.target);
  const root = new TransformNode("machine", scene);
  const materials = new Map<string, StandardMaterial>();
  const materialOf = (hex: string): StandardMaterial => {
    const found = materials.get(hex) ?? color(scene, hex, hex);
    materials.set(hex, found);
    return found;
  };
  const meshes: Mesh[] = [];
  const place = (part: MachinePart): Mesh => {
    const mesh = meshOf(part, scene);
    mesh.material = materialOf(part.color);
    mesh.parent = root;
    mesh.isPickable = false;
    shadows.addShadowCaster(mesh);
    meshes.push(mesh);
    mesh.position.copyFrom(at(part.position));
    const { x, y, z, w } = part.rotation ?? { x: 0, y: 0, z: 0, w: 1 };
    mesh.rotationQuaternion = frame.multiply(new Quaternion(x, y, z, w));
    return mesh;
  };
  const physical = (mesh: Mesh, part: MachinePart): PhysicsAggregate | null => {
    if (!part.body) {
      return null;
    }
    const { mass, friction, restitution, collider } = part.body;
    return new PhysicsAggregate(
      mesh,
      SHAPES[collider.shape],
      { mass, friction, restitution },
      scene,
    );
  };
  for (const part of design.parts.filter((one) => !remade(one))) {
    physical(place(part), part);
  }

  type Part = { mesh: Mesh; body: PhysicsAggregate; start: { p: Vector3; q: Quaternion } };
  let parts: Part[] = [];
  let gate: PhysicsAggregate | null = null;
  let gateMesh: Mesh | null = null;
  let ball2: Part | null = null;
  /** One moving part or the gate, made for a run. */
  const makePart = (one: MachinePart): void => {
    const mesh = place(one);
    const body = physical(mesh, one);
    if (one.kind === "gate") {
      gateMesh = mesh;
      gate = body;
      return;
    }
    if (!body) {
      return;
    }
    // The moving parts can be picked up; the rest lets clicks through to the table under it.
    mesh.isPickable = true;
    const rotation = mesh.rotationQuaternion?.clone() ?? Quaternion.Identity();
    const part = { mesh, body, start: { p: mesh.position.clone(), q: rotation } };
    parts.push(part);
    o.onPart?.(mesh, body);
    if (one.id === design.ball) {
      ball2 = part;
    }
  };
  const make = (): void => {
    // Taken apart in the reverse of the order they were made: the engine hands freed bodies back last first, so the
    // next run's bodies get the same slots in the same order, and so are solved in the same order. Taken apart in
    // any other order, every second run comes out differently.
    gate?.dispose();
    gateMesh?.dispose();
    for (const p of [...parts].reverse()) {
      o.onPartGone?.(p.mesh);
      p.body.dispose();
      p.mesh.dispose();
    }
    parts = [];
    for (const one of design.parts.filter(remade)) {
      makePart(one);
    }
  };
  make();

  let running = false;
  let steps = 0;
  let arrived = false;
  const waits: { step: number; then: (s: Snapshot) => void }[] = [];
  const snapshot = (): Snapshot =>
    parts.map(({ mesh }) => {
      const p = mesh.position;
      const q = mesh.rotationQuaternion ?? Quaternion.Identity();
      return [p.x, p.y, p.z, q.x, q.y, q.z, q.w] as const;
    });
  scene.onAfterPhysicsObservable.add(() => {
    if (!running) {
      return;
    }
    steps++;
    for (let i = waits.length - 1; i >= 0; i--) {
      if (waits[i]!.step !== steps) {
        continue;
      }
      waits[i]!.then(snapshot());
      waits.splice(i, 1);
    }
    if (!arrived && ball2) {
      const p = ball2.mesh.position;
      if (Math.hypot(p.x - o.target.x, p.z - o.target.z) < 0.3) {
        arrived = true;
        o.onEvent?.(
          `The machine pressed its icon after ${(steps / STEPS_PER_SECOND).toFixed(2)} s`,
        );
        o.onArrive();
      }
    }
    // A run ends some time after it arrived, or when it took too long.
    if (steps > STEPS_PER_SECOND * 30) {
      running = false;
    }
  });

  const reset = (): void => {
    running = false;
    steps = 0;
    arrived = false;
    make();
  };
  const run = (): void => {
    reset();
    running = true;
    // The gate drops away: the ball rolls.
    gate?.dispose();
    gate = null;
    gateMesh?.dispose();
    gateMesh = null;
    o.onEvent?.("The machine is running");
  };
  const center = at({ x: 4.5, y: 0.6, z: 0 });
  return {
    run,
    reset,
    get running() {
      return running;
    },
    get steps() {
      return steps;
    },
    snapshot,
    center,
    size: 10,
    after: (step, then) => waits.push({ step, then }),
    get meshes() {
      return meshes.filter((m) => !m.isDisposed());
    },
  };
};
