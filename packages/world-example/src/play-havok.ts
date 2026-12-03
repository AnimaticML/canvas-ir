import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { Scene } from "@babylonjs/core/scene";
import type HavokPhysics from "@babylonjs/havok";
import type { WorldEntity, WorldPosition } from "@canvas-ir/world-document";
import { playPieces } from "./play-pieces";

type Havok = Awaited<ReturnType<typeof HavokPhysics>>;

function vector({ x, y, z = 0 }: WorldPosition): Vector3 {
  return new Vector3(x, y, z);
}

function createBody(entity: WorldEntity, scene: Scene): PhysicsAggregate {
  const movable = entity.kind === "movable";
  const mesh = CreateBox(entity.id, { size: playPieces.get(entity.kind)?.size ?? 1 }, scene);
  mesh.position.copyFrom(vector(entity.worldPosition));
  return new PhysicsAggregate(
    mesh,
    PhysicsShapeType.BOX,
    { mass: movable ? 1 : 0, friction: 0, restitution: 0 },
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

  constructor(entities: ReadonlyMap<string, WorldEntity>, wasm: Havok) {
    this.scene.useRightHandedSystem = true;
    this.plugin = new HavokPlugin(true, wasm);
    this.scene.enablePhysics(Vector3.Zero(), this.plugin);
    for (const entity of entities.values()) {
      if (entity.kind === "movable" || entity.kind === "obstacle") {
        this.aggregates.set(entity.id, createBody(entity, this.scene));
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
