import { Execution } from "@canvas-ir/runtime";
import { World } from "@canvas-ir/three";
import type { WorldEntity, WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
import type { Point, Rect } from "canvas-ir";
import {
  Box3,
  BoxGeometry,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";
import { AuthoringDocument } from "./authoring";
import { isInterviewInstant } from "./interview-time";
import { sources } from "./sources";

export const interviewViewport = { width: 400, height: 300 };

interface DepthShot {
  readonly occurrenceId: string;
  readonly parentSeconds: number;
  readonly entityId: string;
}

type RenderView = (scene: Scene, camera: PerspectiveCamera) => void;

function vector({ x, y, z = 0 }: WorldPosition): Vector3 {
  return new Vector3(x, y, z);
}

function model(entity: WorldEntity): Mesh<BoxGeometry, MeshBasicMaterial> {
  const table = entity.kind === "table";
  const geometry = table ? new BoxGeometry(1.6, 0.12, 0.8) : new BoxGeometry(0.32, 0.56, 0.28);
  const personColor = entity.id === "guest" ? "#33787e" : "#9b4156";
  const color = table ? "#96693e" : personColor;
  const mesh = new Mesh(geometry, new MeshBasicMaterial({ color }));
  mesh.name = entity.id;
  mesh.position.copy(vector(entity.worldPosition));
  if (table) {
    mesh.position.y += 0.76;
  }
  return mesh;
}

function cameraFor(world: WorldSnapshot, occurrenceId: string) {
  const occurrence = world.views.get(occurrenceId);
  const pose = occurrence && world.cameras.get(occurrence.cameraId);
  const target = pose && world.entities.get(pose.targetId);
  if (!pose || !target) {
    throw new Error(`Missing camera or target for "${occurrenceId}"`);
  }
  const { width, height } = interviewViewport;
  const camera = new PerspectiveCamera(55, width / height, 0.1, 100);
  camera.name = pose.id;
  camera.position.copy(vector(pose.worldPosition));
  camera.lookAt(vector(target.worldPosition));
  camera.updateMatrixWorld(true);
  return camera;
}

function screenPoint(position: Vector3, camera: PerspectiveCamera): Point {
  const projected = position.clone().project(camera);
  const { width, height } = interviewViewport;
  return { x: ((1 + projected.x) / 2) * width, y: ((1 - projected.y) / 2) * height };
}

function projectedBounds({ min, max }: Box3, camera: PerspectiveCamera): Rect {
  const points: Point[] = [];
  for (const x of [min.x, max.x]) {
    for (const y of [min.y, max.y]) {
      points.push(screenPoint(new Vector3(x, y, min.z), camera));
      points.push(screenPoint(new Vector3(x, y, max.z), camera));
    }
  }
  const columns = points.map(({ x }) => x);
  const rows = points.map(({ y }) => y);
  const x = Math.min(...columns);
  const y = Math.min(...rows);
  return { x, y, width: Math.max(...columns) - x, height: Math.max(...rows) - y };
}

export class DepthInterview {
  readonly execution = new Execution("interview-depth");

  private readonly document: AuthoringDocument;

  private readonly scene = new Scene();

  private readonly models: readonly Mesh<BoxGeometry, MeshBasicMaterial>[];

  private readonly entitySources;

  constructor(source: string) {
    this.document = new AuthoringDocument(source);
    if (this.document.world.space !== "3d") {
      throw new Error("Expected a 3D interview document");
    }
    this.models = [...this.document.world.entities.values()].map(model);
    this.scene.add(...this.models);
    this.scene.updateMatrixWorld(true);
    this.entitySources = sources(this.document.world);
  }

  get revision() {
    return this.document.revision;
  }

  save() {
    return this.document.save();
  }

  moveCamera(cameraId: string, position: WorldPosition): void {
    this.document.moveCamera(cameraId, position);
  }

  capture(shot: DepthShot, render?: RenderView) {
    const clock = this.execution.readClock();
    if (!isInterviewInstant(shot.occurrenceId, shot.parentSeconds, clock.seconds)) {
      return { status: "unsupported", capability: "historical-state" } as const;
    }
    const camera = cameraFor(this.document.world, shot.occurrenceId);
    const world = new World({ root: this.scene, camera, size: () => interviewViewport });
    const subject = world.object(shot.entityId);
    if (!subject) {
      throw new Error(`Missing subject "${shot.entityId}"`);
    }
    const box = new Box3().setFromObject(subject);
    const point = screenPoint(box.getCenter(new Vector3()), camera);
    const hit = world.hit(point)?.named?.name;
    const state = { clock, revision: this.revision, occurrenceId: shot.occurrenceId };
    render?.(this.scene, camera);
    return {
      status: "ready",
      cameraId: camera.name,
      state,
      bounds: projectedBounds(box, camera),
      pickedSource: hit ? (this.entitySources.get(hit) ?? null) : null,
    } as const;
  }

  dispose(): void {
    this.execution.dispose();
    for (const mesh of this.models) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
