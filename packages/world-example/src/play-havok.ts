import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCapsule } from "@babylonjs/core/Meshes/Builders/capsuleBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { Scene } from "@babylonjs/core/scene";
import type { WorldEntity, WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
import { bodiesOf } from "./body-component";
import type { Body, Collider } from "./body-component";

import { fixedHavok } from "./fixed-havok";
import type { Havok } from "./fixed-havok";

function vector({ x, y, z = 0 }: WorldPosition): Vector3 {
  return new Vector3(x, y, z);
}

function colliderMesh(id: string, collider: Collider, scene: Scene): Mesh {
  const { radius = 0.5, height = 1, size = 1 } = collider;
  const { x: width, y: tall, z: depth } = collider.extent ?? { x: size, y: size, z: size };
  switch (collider.shape) {
    case "sphere":
      return CreateSphere(id, { diameter: radius * 2 }, scene);
    case "capsule":
      return CreateCapsule(id, { radius, height }, scene);
    default:
      return CreateBox(id, { width, height: tall, depth }, scene);
  }
}

const SHAPES = {
  box: PhysicsShapeType.BOX,
  sphere: PhysicsShapeType.SPHERE,
  capsule: PhysicsShapeType.CAPSULE,
  // A 3D host has no drawing to read these off; it uses the mesh it made.
  hull: PhysicsShapeType.CONVEX_HULL,
  outline: PhysicsShapeType.MESH,
} as const;

function createBody(entity: WorldEntity, body: Body, scene: Scene): PhysicsAggregate {
  const mesh = colliderMesh(entity.id, body.collider, scene);
  mesh.position.copyFrom(vector(entity.worldPosition));
  const { mass, friction, restitution } = body;
  return new PhysicsAggregate(
    mesh,
    SHAPES[body.collider.shape],
    { mass, friction, restitution },
    scene,
  );
}

function steer(aggregate: PhysicsAggregate, target: Vector3, delta: number): boolean {
  const offset = target.subtract(aggregate.transformNode.position);
  const distance = offset.length();
  if (distance < 0.0001) {
    aggregate.body.setLinearVelocity(Vector3.Zero());
    return false;
  }
  aggregate.body.setLinearVelocity(offset.scale(Math.min(3, distance / delta) / distance));
  return true;
}

export class HavokBoard {
  private readonly engine = new NullEngine();

  private readonly scene = new Scene(this.engine);

  private readonly plugin: HavokPlugin;

  private readonly aggregates = new Map<string, PhysicsAggregate>();

  private readonly targets = new Map<string, Vector3>();

  /** Each thing with a body (authored, or implied by its kind in older files) becomes physical. */
  constructor(world: WorldSnapshot, wasm: Havok) {
    this.plugin = fixedHavok(this.scene, wasm);
    for (const [id, body] of bodiesOf(world)) {
      const entity = world.entities.get(id);
      if (entity) {
        this.aggregates.set(id, createBody(entity, body, this.scene));
      }
    }
  }

  move(id: string, target: WorldPosition): void {
    this.targets.set(id, vector(target));
  }

  stop(id: string): void {
    this.targets.delete(id);
    this.aggregates.get(id)?.body.setLinearVelocity(Vector3.Zero());
    this.aggregates.get(id)?.body.setAngularVelocity(Vector3.Zero());
  }

  position(id: string): WorldPosition | undefined {
    const position = this.aggregates.get(id)?.transformNode.position;
    return position && { x: position.x, y: position.y, z: position.z };
  }

  step(delta: number): void {
    for (const [id, target] of this.targets) {
      const body = this.aggregates.get(id);
      if (body && !steer(body, target, delta)) {
        this.targets.delete(id);
      }
    }
    const bodies = [...this.aggregates.values()].map(({ body }) => body);
    this.plugin.executeStep(delta, bodies);
  }

  dispose(): void {
    for (const aggregate of this.aggregates.values()) {
      aggregate.dispose();
    }
    this.scene.dispose();
    this.engine.dispose();
  }
}
