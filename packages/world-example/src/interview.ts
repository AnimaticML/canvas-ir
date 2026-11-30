import assert from "node:assert/strict";
import { SceneObserver } from "@canvas-ir/observation";
import type { Observation, ObservationRequest, TemporaryView } from "@canvas-ir/observation";
import { Execution, sourceTime } from "@canvas-ir/runtime";
import type { SourceRange } from "@canvas-ir/runtime";
import type { WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
import { RecordingContext, Scene } from "canvas-ir";
import type { Point } from "canvas-ir";
import { AuthoringDocument } from "./authoring";
import { sources } from "./sources";

const point = ({ x, y }: WorldPosition): Point => ({ x: 180 + x * 50, y: 175 - y * 50 });

function interviewScene(world: WorldSnapshot): Scene {
  const draw = new RecordingContext();
  for (const entity of world.entities.values()) {
    const { x, y } = point(entity.worldPosition);
    draw.beginGroup({ id: entity.id });
    if (entity.kind === "table") {
      draw.fillStyle = "#96693e";
      draw.fillRect(x - 78, y - 7, 156, 14);
      draw.fillRect(x - 63, y + 7, 8, 35);
      draw.fillRect(x + 55, y + 7, 8, 35);
    } else {
      draw.fillStyle = entity.id === "guest" ? "#33787e" : "#9b4156";
      draw.fillRect(x - 13, y - 3, 26, 46);
      draw.beginPath();
      draw.arc(x, y - 14, 12, 0, 2 * Math.PI);
      draw.fill();
    }
    draw.endGroup();
  }
  return new Scene(draw.getDocument());
}

const shotRanges: Readonly<Record<string, SourceRange>> = {
  shot: { parentStart: 0, sourceStart: 0, duration: 2 },
  "reverse-shot": { parentStart: 5, sourceStart: 0.5, duration: 2 },
};

interface ShotRequest {
  readonly occurrenceId: string;
  readonly parentSeconds: number;
  readonly entityId: string;
  readonly temporary?: readonly TemporaryView[];
}

function viewRequest(world: WorldSnapshot, shot: ShotRequest): ObservationRequest {
  const occurrence = world.views.get(shot.occurrenceId);
  const camera = occurrence && world.cameras.get(occurrence.cameraId);
  const character = world.entities.get(shot.entityId);
  assert(camera && character);
  const cameraTarget = world.entities.get(camera.targetId);
  assert(cameraTarget);
  const target = point(cameraTarget.worldPosition);
  const cameraPosition = point(camera.worldPosition);
  const rect = {
    x: (target.x + cameraPosition.x) / 2 - 120,
    y: (target.y + cameraPosition.y) / 2 - 35,
    width: 240,
    height: 155,
  };
  const picked = point(character.worldPosition);
  return {
    views: [{ id: camera.id, rect }, ...(shot.temporary ?? [])],
    queries: [
      { kind: "pick", viewId: camera.id, point: { x: picked.x - rect.x, y: picked.y - rect.y } },
      { kind: "bounds", runtimeId: shot.entityId },
    ],
  };
}

class Interview {
  readonly execution = new Execution("interview");

  private readonly document: AuthoringDocument;

  private scene: Scene;

  private sceneRevision: number;

  constructor(source: string) {
    this.document = new AuthoringDocument(source);
    this.scene = interviewScene(this.document.world);
    this.sceneRevision = this.document.revision;
  }

  async capture(shot: ShotRequest): Promise<Observation> {
    const range = shotRanges[shot.occurrenceId];
    if (!range) {
      throw new Error(`Unknown occurrence "${shot.occurrenceId}"`);
    }
    if (sourceTime(range, shot.parentSeconds) !== this.execution.readClock().seconds) {
      return { status: "unsupported", capability: "historical-state" };
    }
    const observer = this.observer(shot.occurrenceId);
    try {
      return await observer.capture(viewRequest(this.document.world, shot));
    } finally {
      observer.dispose();
    }
  }

  private observer(occurrenceId: string): SceneObserver {
    const { world, revision } = this.document;
    if (this.sceneRevision !== revision) {
      this.scene = interviewScene(world);
      this.sceneRevision = revision;
    }
    return new SceneObserver(this.scene, {
      sources: sources(world),
      readState: () => ({
        instanceId: this.execution.id,
        occurrenceId,
        coordinateSpace: "interview-elevation",
        clocks: [this.execution.readClock()],
        revision: this.document.revision,
      }),
    });
  }

  save() {
    return this.document.save();
  }

  reopen(saved: unknown): void {
    this.document.reopen(saved);
  }

  move(entityId: string, position: WorldPosition): void {
    this.document.move(entityId, position);
  }

  camera(viewId: string, cameraId: string): void {
    this.document.camera(viewId, cameraId);
  }

  undo(): void {
    this.document.undo();
  }

  activeCamera() {
    return this.document.world.views.get("shot")?.cameraId;
  }
}

export function createInterview(source: string) {
  return new Interview(source);
}
