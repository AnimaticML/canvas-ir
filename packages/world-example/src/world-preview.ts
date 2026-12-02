import { World } from "@canvas-ir/three";
import type { WorldEntity, WorldSnapshot } from "@canvas-ir/world-document";
import { Box3, BoxGeometry, Mesh, MeshBasicMaterial, Scene } from "three";
import { previewCamera, worldVector, worldViewport } from "./preview-camera";

export { worldViewport } from "./preview-camera";

function model(entity: WorldEntity, space: WorldSnapshot["space"]) {
  const table = entity.kind === "table";
  const geometry = table ? new BoxGeometry(1.6, 0.12, 0.8) : new BoxGeometry(0.32, 0.56, 0.28);
  const personColor = entity.id === "guest" ? "#33787e" : "#9b4156";
  const color = table ? "#96693e" : personColor;
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color }));
  mesh.name = entity.id;
  mesh.position.copy(worldVector(entity.worldPosition));
  if (table && space === "3d") {
    mesh.position.y += 0.76;
  }
  return { mesh, color };
}

export class WorldPreview {
  private readonly scene = new Scene();

  private readonly models: ReturnType<typeof model>[] = [];

  private readonly bounds: Box3;

  readonly unsupported: WorldEntity[] = [];

  constructor(snapshot: WorldSnapshot) {
    for (const entity of snapshot.entities.values()) {
      if (entity.kind !== "table" && entity.kind !== "person") {
        this.unsupported.push(entity);
        continue;
      }
      const entry = model(entity, snapshot.space);
      this.models.push(entry);
      this.scene.add(entry.mesh);
    }
    this.scene.updateMatrixWorld(true);
    this.bounds = new Box3().setFromObject(this.scene);
  }

  frame(snapshot: WorldSnapshot, cameraId?: string) {
    const camera = previewCamera(snapshot, this.bounds, cameraId);
    const picker = new World({ root: this.scene, camera, size: () => worldViewport });
    return { scene: this.scene, camera, picker };
  }

  highlight(selectedId: string): void {
    for (const { mesh, color } of this.models) {
      mesh.material.color.set(mesh.name === selectedId ? "#165bdb" : color);
    }
  }

  dispose(): void {
    for (const { mesh } of this.models) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
