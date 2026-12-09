import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import { buildRoom, disposeRoom, moveRoom } from "@canvas-ir/world-example/room-babylon";
import type { BuiltRoom } from "@canvas-ir/world-example/room-babylon";
import type { LightingBoard } from "./model";

export class LightingScene {
  private readonly engine: Engine;

  private readonly scene: Scene;

  private built: { board: LightingBoard; room: BuiltRoom } | null = null;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.engine = new Engine(canvas, true, { preserveDrawingBuffer: true });
    this.scene = new Scene(this.engine);
    this.scene.clearColor = new Color4(0.035, 0.06, 0.08, 1);
    this.scene.activeCamera = new ArcRotateCamera(
      "review",
      -Math.PI / 2,
      Math.PI / 3.3,
      9.5,
      new Vector3(0, 0, 0),
      this.scene,
    );
  }

  /** The board's meshes and lights, built again when another board is opened and moved when it is edited. */
  private roomOf(board: LightingBoard): BuiltRoom {
    if (this.built?.board !== board) {
      if (this.built) {
        disposeRoom(this.built.room);
      }
      this.built = { board, room: buildRoom(this.scene, board.room, board.resources) };
      this.scene.executeWhenReady(() => {
        this.draw();
        this.canvas.dataset.ready = "true";
      });
    }
    moveRoom(this.built.room, board.room);
    return this.built.room;
  }

  draw(): void {
    this.scene.render();
  }

  show(board: LightingBoard, enabled: boolean): void {
    const room = this.roomOf(board);
    for (const light of room.lights.values()) {
      if (light instanceof PointLight) {
        light.setEnabled(enabled);
      }
    }
    this.draw();
  }

  previewLamp(x: number): void {
    this.preview("lamp", x);
  }

  previewPiece(x: number): void {
    this.preview("piece", x);
  }

  private preview(id: string, x: number): void {
    const node = this.built?.room.meshes.get(id) ?? this.built?.room.lights.get(id);
    if (node && "position" in node) {
      node.position.x = x;
    }
    this.draw();
  }

  resize(): void {
    this.engine.resize();
    this.draw();
  }

  dispose(): void {
    this.scene.dispose();
    this.engine.dispose();
  }
}
