// Babylon.js meshes and lights for a room's `mesh` and `light` elements (see
// room-components.ts), placed where the world puts them. A surface is left to
// its host, which knows how to draw the document it shows.
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { Light as BabylonLight } from "@babylonjs/core/Lights/light";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { PhysicsShapeType } from "@babylonjs/core/Physics/v2/IPhysicsEnginePlugin";
import { PhysicsAggregate } from "@babylonjs/core/Physics/v2/physicsAggregate";
import type { Scene } from "@babylonjs/core/scene";
import type { WorldEntity, WorldPosition } from "@canvas-ir/world-document";
import type { Body } from "./body-component";
import type { Light, MeshShape, Part, Room, Vec3 } from "./room-components";

function vector({ x, y, z = 0 }: WorldPosition | Vec3): Vector3 {
  return new Vector3(x, y, z);
}

/** A Babylon mesh for a `mesh` element's shape. */
export function shapeMesh(id: string, shape: MeshShape, scene: Scene): Mesh {
  const { x: width, y: height, z: depth } = shape.extent ?? { x: 1, y: 1, z: 1 };
  const radius = shape.radius ?? 0.5;
  switch (shape.shape) {
    case "sphere":
      return CreateSphere(id, { diameter: radius * 2, segments: 24 }, scene);
    case "cylinder":
      return CreateCylinder(id, { diameter: radius * 2, height: shape.height ?? 1 }, scene);
    case "ground":
      return CreateGround(id, { width, height: depth }, scene);
    default:
      return CreateBox(id, { width, height, depth }, scene);
  }
}

/** Puts a Babylon mesh where an element is in the world, turned as it is. */
export function place(node: Mesh, entity: WorldEntity): void {
  node.position.copyFrom(vector(entity.worldPosition));
  const turn = entity.worldRotation;
  if (turn && "w" in turn) {
    node.rotationQuaternion = new Quaternion(turn.x, turn.y, turn.z, turn.w).normalize();
  }
}

function material(
  { entity, value }: Part<MeshShape>,
  scene: Scene,
  texture: string | undefined,
): StandardMaterial {
  const paint = new StandardMaterial(entity.id, scene);
  const tint = Color3.FromHexString(value.color ?? "#ffffff");
  if (value.unlit) {
    paint.disableLighting = true;
    paint.diffuseColor = Color3.Black();
    paint.emissiveColor = texture ? Color3.Black() : tint;
    if (texture) {
      paint.emissiveTexture = new Texture(texture, scene);
    }
  } else {
    paint.diffuseColor = tint;
    if (texture) {
      paint.diffuseTexture = new Texture(texture, scene);
    }
  }
  return paint;
}

const MAKERS = {
  point: (entity: WorldEntity, _direction: Vector3, scene: Scene) =>
    new PointLight(entity.id, vector(entity.worldPosition), scene),
  directional: (entity: WorldEntity, direction: Vector3, scene: Scene) =>
    new DirectionalLight(entity.id, direction, scene),
  ambient: (entity: WorldEntity, direction: Vector3, scene: Scene) =>
    new HemisphericLight(entity.id, direction, scene),
} as const;

function light({ entity, value }: Part<Light>, scene: Scene): BabylonLight {
  const direction = vector(value.direction ?? { x: 0, y: -1, z: 0 });
  const made = MAKERS[value.type](entity, direction, scene);
  if (made instanceof DirectionalLight) {
    made.position = vector(entity.worldPosition);
  }
  if (made instanceof HemisphericLight && value.ground) {
    made.groundColor = Color3.FromHexString(value.ground);
  }
  made.diffuse = Color3.FromHexString(value.color);
  made.intensity = value.intensity;
  return made;
}

/** What a room was built into: each element's mesh or light, and the shadows its lights cast. */
export interface BuiltRoom {
  readonly meshes: ReadonlyMap<string, Mesh>;
  readonly lights: ReadonlyMap<string, BabylonLight>;
  readonly shadows: readonly ShadowGenerator[];
}

function shadowsOf(made: BabylonLight, value: Light): ShadowGenerator | undefined {
  if (!value.shadows || !(made instanceof DirectionalLight || made instanceof PointLight)) {
    return undefined;
  }
  const shadows = new ShadowGenerator(2048, made);
  shadows.useBlurExponentialShadowMap = true;
  shadows.blurKernel = 16;
  return shadows;
}

/**
 * Builds a room's meshes and lights in a scene. `resources` gives each
 * resource ID's URI, for meshes textured by their element's `resource`.
 */
export function buildRoom(
  scene: Scene,
  room: Room,
  resources: ReadonlyMap<string, string> = new Map(),
): BuiltRoom {
  const meshes = new Map<string, Mesh>();
  for (const part of room.meshes) {
    const mesh = shapeMesh(part.entity.id, part.value, scene);
    place(mesh, part.entity);
    mesh.setMaterialById(material(part, scene, resources.get(part.entity.resourceId ?? "")).id);
    meshes.set(part.entity.id, mesh);
  }
  const lights = new Map<string, BabylonLight>();
  const shadows: ShadowGenerator[] = [];
  for (const part of room.lights) {
    const made = light(part, scene);
    lights.set(part.entity.id, made);
    const caster = shadowsOf(made, part.value);
    if (caster) {
      shadows.push(caster);
    }
  }
  for (const mesh of meshes.values()) {
    for (const caster of shadows) {
      caster.addShadowCaster(mesh);
    }
  }
  return { meshes, lights, shadows };
}

/** Moves what a room was built into to where the room's elements are now. */
export function moveRoom(built: BuiltRoom, room: Room): void {
  for (const { entity } of room.meshes) {
    const mesh = built.meshes.get(entity.id);
    if (mesh) {
      place(mesh, entity);
    }
  }
  for (const { entity } of room.lights) {
    const light = built.lights.get(entity.id);
    if (light instanceof PointLight || light instanceof DirectionalLight) {
      light.position = vector(entity.worldPosition);
    }
  }
}

/** Disposes what a room was built into. */
export function disposeRoom(built: BuiltRoom): void {
  for (const node of [...built.shadows, ...built.meshes.values(), ...built.lights.values()]) {
    node.dispose();
  }
}

const BODY_SHAPES = {
  box: PhysicsShapeType.BOX,
  sphere: PhysicsShapeType.SPHERE,
  capsule: PhysicsShapeType.CAPSULE,
  hull: PhysicsShapeType.CONVEX_HULL,
  outline: PhysicsShapeType.MESH,
} as const;

/**
 * Makes physical the meshes that have a body, by the ID of their element. A
 * physics engine must be enabled on the scene. The collider's shape is fitted
 * to the mesh, as Babylon does.
 */
export function addBodies(
  scene: Scene,
  built: BuiltRoom,
  bodies: ReadonlyMap<string, Body>,
): PhysicsAggregate[] {
  const made: PhysicsAggregate[] = [];
  for (const [id, { mass, friction, restitution, collider }] of bodies) {
    const mesh = built.meshes.get(id);
    if (mesh) {
      made.push(
        new PhysicsAggregate(
          mesh,
          BODY_SHAPES[collider.shape],
          { mass, friction, restitution },
          scene,
        ),
      );
    }
  }
  return made;
}
