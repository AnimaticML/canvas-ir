import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import type { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import { Scene } from "@babylonjs/core/scene";
import type { WorldPosition } from "@canvas-ir/world-document";
import { breakableSpec, tileSize } from "./breakable-spec";
import { fixedHavok } from "./fixed-havok";
import type { Havok } from "./fixed-havok";

type BoardSpec = ReturnType<typeof breakableSpec>;

const tickSeconds = 1 / 60;

function position(body: PhysicsAggregate): Required<WorldPosition> {
  const { x, y, z } = body.transformNode.position;
  return { x, y, z };
}

interface Box {
  id: string;
  position: WorldPosition;
  width: number;
  height: number;
  depth: number;
}

function createBox(scene: Scene, box: Box, mass: number): PhysicsAggregate {
  const mesh = CreateBox(box.id, { width: box.width, height: box.height, depth: box.depth }, scene);
  const { x, y, z = 0 } = box.position;
  mesh.position.set(x, y, z);
  return new PhysicsAggregate(
    mesh,
    PhysicsShapeType.BOX,
    { mass, friction: 0, restitution: 0 },
    scene,
  );
}

function side(wall: BoardSpec["wall"], sign: number): Box {
  const width = (wall.width - wall.opening) / 2;
  const x = wall.position.x + (sign * (wall.opening + width)) / 2;
  return {
    ...wall,
    id: `${wall.id}/${sign < 0 ? "left" : "right"}`,
    width,
    position: { ...wall.position, x },
  };
}

export class BreakableBoard {
  private readonly engine = new NullEngine();

  private readonly scene = new Scene(this.engine);

  private readonly plugin: HavokPlugin;

  private readonly walls: readonly PhysicsAggregate[];

  private readonly tile: PhysicsAggregate;

  private center: PhysicsAggregate | undefined;

  private impulse = 0;

  private stepped = 0;

  private constructor(
    private readonly spec: BoardSpec,
    wasm: Havok,
  ) {
    this.plugin = fixedHavok(this.scene, wasm);
    const { wall, tile } = spec;
    this.walls = [-1, 1].map((sign) => createBox(this.scene, side(wall, sign), 0));
    // A break committed to the document opens the passage from the start.
    this.center = wall.broken
      ? undefined
      : createBox(this.scene, { ...wall, width: wall.opening }, 0);
    this.tile = createBox(
      this.scene,
      { ...tile, width: tileSize, height: tileSize, depth: tileSize },
      1,
    );
    this.tile.body.setCollisionCallbackEnabled(true);
    this.plugin.onCollisionObservable.add(({ collider, collidedAgainst, impulse }) => {
      if (collider === this.center?.body || collidedAgainst === this.center?.body) {
        this.impulse = Math.max(this.impulse, impulse);
      }
    });
  }

  static open(source: string, wasm: Havok): BreakableBoard {
    return new BreakableBoard(breakableSpec(source), wasm);
  }

  /** Fixed physics steps run since the board opened. */
  get ticks(): number {
    return this.stepped;
  }

  step(speed: number): void {
    this.stepped += 1;
    const end = this.finishZ;
    const remaining = end - position(this.tile).z;
    this.tile.body.setLinearVelocity(
      new Vector3(0, 0, Math.max(0, Math.min(speed, remaining / tickSeconds))),
    );
    const bodies = [...this.walls, this.tile, ...(this.center ? [this.center] : [])];
    this.plugin.executeStep(
      tickSeconds,
      bodies.map(({ body }) => body),
    );
    const center = this.center;
    if (center && this.impulse >= this.spec.wall.threshold) {
      center.dispose();
      center.transformNode.dispose();
      this.center = undefined;
    }
  }

  private get finishZ(): number {
    const { wall } = this.spec;
    // Keep the nominal goal and extend it when the tile needs more room beyond the wall.
    return (wall.position.z ?? 0) + Math.max(2, wall.depth / 2 + tileSize);
  }

  crossed(): boolean {
    const { wall } = this.spec;
    const farFace = (wall.position.z ?? 0) + wall.depth / 2;
    this.tile.transformNode.computeWorldMatrix(true);
    return this.tile.body.getBoundingBox().minimumWorld.z > farFace;
  }

  read() {
    const { tile, wall } = this.spec;
    return {
      startZ: tile.position.z ?? 0,
      finishZ: this.finishZ,
      tile: { id: tile.id, position: position(this.tile), size: tileSize },
      wall: {
        ...wall,
        position: { ...wall.position },
        state: this.center ? "intact" : "broken",
        peakImpulse: this.impulse,
        segments: [
          side(wall, -1),
          ...(this.center
            ? [{ ...wall, position: { ...wall.position }, width: wall.opening }]
            : []),
          side(wall, 1),
        ],
      },
    };
  }

  dispose(): void {
    this.center?.dispose();
    this.tile.dispose();
    for (const wall of this.walls) {
      wall.dispose();
    }
    this.scene.dispose();
    this.engine.dispose();
  }
}
