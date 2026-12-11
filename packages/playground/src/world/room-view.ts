// The 3D view of a room World (meshes, lights and surfaces) for the Animanta
// editor: Babylon.js draws what `roomOf` reads, an orbit camera looks around
// it, and a click picks the entity under the pointer. Edits that only move
// things move what is built; anything else rebuilds the room.
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import "@babylonjs/core/Culling/ray";
import { HighlightLayer } from "@babylonjs/core/Layers/highlightLayer";
import "@babylonjs/core/Layers/effectLayerSceneComponent";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { Scene } from "@babylonjs/core/scene";
import type { WorldSnapshot } from "@canvas-ir/world-document";
import { roomOf } from "@canvas-ir/world-example/room";
import type { Room } from "@canvas-ir/world-example/room";
import { buildRoom, disposeRoom, moveRoom, place } from "@canvas-ir/world-example/room-babylon";
import type { BuiltRoom } from "@canvas-ir/world-example/room-babylon";

/** Whether a World has anything the room view draws. */
export function isRoom(world: WorldSnapshot): boolean {
  const names = new Set(["canvas-ir.mesh", "canvas-ir.light", "canvas-ir.surface"]);
  return (
    world.space === "3d" &&
    [...world.entities.values()].some((entity) =>
      names.has(world.components.get(entity.componentId ?? "")?.name ?? ""),
    )
  );
}

function shapeKey(room: Room): string {
  const parts = [...room.meshes, ...room.lights, ...room.surfaces];
  return JSON.stringify(parts.map(({ entity }) => [entity.id, entity.parameters]));
}

export class RoomView {
  readonly element = document.createElement("canvas");

  private readonly engine: Engine;

  private readonly scene: Scene;

  private readonly highlight: HighlightLayer;

  private built: BuiltRoom | null = null;

  private surfaces = new Map<string, Mesh>();

  private shape = "";

  private readonly camera: ArcRotateCamera;

  /** Light for a room that has none of its own yet, so its pieces can be seen; it is not saved. */
  private readonly fill: HemisphericLight;

  constructor() {
    this.element.width = 960;
    this.element.height = 600;
    this.element.setAttribute("aria-label", "3D view of the World");
    this.engine = new Engine(this.element, true, { preserveDrawingBuffer: true, stencil: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.08, 0.09, 0.11, 1);
    this.fill = new HemisphericLight("view/fill", new Vector3(0.3, 1, -0.4), this.scene);
    this.fill.intensity = 0.9;
    const camera = new ArcRotateCamera(
      "orbit",
      -Math.PI / 2.4,
      1.05,
      9,
      new Vector3(0, 0.8, 0),
      this.scene,
    );
    camera.lowerRadiusLimit = 1;
    camera.upperRadiusLimit = 60;
    camera.wheelDeltaPercentage = 0.02;
    camera.attachControl(this.element, true);
    this.camera = camera;
    this.highlight = new HighlightLayer("selected", this.scene);
    this.floor();
    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
  }

  /** The meshes in the view, by entity ID. */
  get meshes(): ReadonlyMap<string, Mesh> {
    return new Map([...(this.built?.meshes ?? []), ...this.surfaces]);
  }

  show(world: WorldSnapshot, selectedId: string): void {
    const room = roomOf(world);
    const shape = shapeKey(room);
    if (this.built && shape === this.shape) {
      this.move(this.built, room);
    } else {
      this.rebuild(room);
      this.shape = shape;
    }
    this.select(selectedId);
  }

  private move(built: BuiltRoom, room: Room): void {
    moveRoom(built, room);
    for (const { entity } of room.surfaces) {
      const panel = this.surfaces.get(entity.id);
      if (panel) {
        place(panel, entity);
      }
    }
  }

  /** The entity under a click, or "" for none. */
  pick(event: MouseEvent): string {
    const rectangle = this.element.getBoundingClientRect();
    const scale = this.engine.getRenderWidth() / rectangle.width;
    const hit = this.scene.pick(
      (event.clientX - rectangle.left) * scale,
      (event.clientY - rectangle.top) * scale,
    );
    const id = hit.pickedMesh?.id ?? "";
    return this.meshes.has(id) ? id : "";
  }

  dispose(): void {
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }

  private rebuild(room: Room): void {
    if (this.built) {
      disposeRoom(this.built);
    }
    for (const panel of this.surfaces.values()) {
      panel.dispose();
    }
    const first = this.built === null;
    this.built = buildRoom(this.scene, room);
    this.fill.setEnabled(room.lights.length === 0);
    this.surfaces = new Map(
      room.surfaces.map(({ entity, value }) => {
        const panel = CreatePlane(
          entity.id,
          { width: value.width, height: value.height },
          this.scene,
        );
        const material = new StandardMaterial(`${entity.id}/screen`, this.scene);
        material.diffuseColor = new Color3(0.93, 0.94, 0.96);
        material.backFaceCulling = false;
        panel.setMaterialById(material.id);
        place(panel, entity);
        return [entity.id, panel];
      }),
    );
    if (first) {
      this.frame();
    }
  }

  /** A floor grid under the room, only in the view: it is not part of the World. */
  private floor(): void {
    const floor = CreateGround(
      "view/floor",
      { width: 20, height: 20, subdivisions: 20 },
      this.scene,
    );
    const material = new StandardMaterial("view/floor", this.scene);
    material.diffuseColor = new Color3(0.22, 0.24, 0.28);
    material.wireframe = true;
    floor.setMaterialById(material.id);
    floor.isPickable = false;
  }

  /** Looks at the middle of what the room has. */
  private frame(): void {
    const meshes = [...this.meshes.values()];
    if (!meshes.length) {
      return;
    }
    const centers = meshes.map((mesh) => mesh.getBoundingInfo().boundingSphere.centerWorld);
    const sum = centers.reduce((total, center) => total.add(center), Vector3.Zero());
    this.camera.setTarget(sum.scale(1 / centers.length));
  }

  private select(id: string): void {
    this.highlight.removeAllMeshes();
    const mesh = this.meshes.get(id);
    if (mesh) {
      this.highlight.addMesh(mesh, Color3.FromHexString("#38bdf8"));
    }
  }
}
