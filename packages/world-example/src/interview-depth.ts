import { Execution } from "@canvas-ir/runtime";
import type { WorldPosition } from "@canvas-ir/world-document";
import type { Point, Rect } from "canvas-ir";
import { Box3, Vector3 } from "three";
import type { Camera, Scene } from "three";
import { AuthoringDocument } from "./authoring";
import { isInterviewInstant } from "./interview-time";
import type { Sequence } from "./sequence";
import { sources } from "./sources";
import { WorldPreview, worldViewport } from "./world-preview";

export const interviewViewport = worldViewport;

interface DepthShot {
  readonly occurrenceId: string;
  readonly parentSeconds: number;
  readonly entityId: string;
}

type RenderView = (scene: Scene, camera: Camera) => void;

type PreviewFrame = ReturnType<WorldPreview["frame"]>;

function screenPoint(position: Vector3, camera: Camera): Point {
  const projected = position.clone().project(camera);
  const { width, height } = interviewViewport;
  return { x: ((1 + projected.x) / 2) * width, y: ((1 - projected.y) / 2) * height };
}

function projectedBounds({ min, max }: Box3, camera: Camera): Rect {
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

  private readonly preview: WorldPreview;

  private readonly entitySources;

  /** `sequence` is the host document that places each view on the time line. */
  constructor(
    source: string,
    private readonly sequence: Sequence,
  ) {
    this.document = new AuthoringDocument(source);
    if (this.document.world.space !== "3d") {
      throw new Error("Expected a 3D interview document");
    }
    this.preview = new WorldPreview(this.document.world);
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

  undo(): void {
    this.document.undo();
  }

  capture(shot: DepthShot, render?: RenderView) {
    const clock = this.execution.readClock();
    const cut = { sequence: this.sequence, world: this.document.world };
    if (!isInterviewInstant(cut, shot, clock.seconds)) {
      return { status: "unsupported", capability: "historical-state" } as const;
    }
    const snapshot = this.document.world;
    const view = snapshot.views.get(shot.occurrenceId);
    if (!view) {
      throw new Error(`Missing view "${shot.occurrenceId}"`);
    }
    const { scene, camera, picker } = this.preview.frame(snapshot, view.cameraId);
    const subject = picker.object(shot.entityId);
    if (!subject) {
      throw new Error(`Missing subject "${shot.entityId}"`);
    }
    const box = new Box3().setFromObject(subject);
    const point = screenPoint(box.getCenter(new Vector3()), camera);
    const pickedSource = this.pickedSource(picker, point);
    const state = { clock, revision: this.revision, occurrenceId: shot.occurrenceId };
    render?.(scene, camera);
    return {
      status: "ready",
      cameraId: camera.name,
      state,
      bounds: projectedBounds(box, camera),
      pickedSource,
    } as const;
  }

  private pickedSource(picker: PreviewFrame["picker"], point: Point) {
    const hit = picker.hit(point)?.named?.name;
    return hit ? (this.entitySources.get(hit) ?? null) : null;
  }

  dispose(): void {
    this.execution.dispose();
    this.preview.dispose();
  }
}
