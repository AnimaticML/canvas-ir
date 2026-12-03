import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { PointLight } from "@babylonjs/core/Lights/pointLight";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { Scene } from "@babylonjs/core/scene";
import type { WorldPosition } from "@canvas-ir/world-document";
import type { LightingBoard } from "./model";

function vector({ x, y, z }: WorldPosition): Vector3 {
  return new Vector3(x, y, z ?? 0);
}

export class LightingScene {
  private readonly engine: Engine;

  private readonly scene: Scene;

  private readonly ground;

  private readonly piece;

  private readonly point: PointLight;

  constructor(canvas: HTMLCanvasElement, texture: string) {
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
    const sky = new HemisphericLight("ambient", Vector3.Up(), this.scene);
    sky.intensity = 0.24;
    this.point = new PointLight("lamp", Vector3.Zero(), this.scene);
    this.point.diffuse = new Color3(1, 0.75, 0.4);
    this.point.intensity = 1.6;
    this.ground = CreateGround("floor", { width: 8, height: 8 }, this.scene);
    this.ground.setMaterialById(this.bakedMaterial(texture).id);
    this.piece = CreateSphere("piece", { diameter: 1.4, segments: 24 }, this.scene);
    const porcelain = new StandardMaterial("porcelain", this.scene);
    porcelain.diffuseColor = new Color3(0.62, 0.74, 0.8);
    this.piece.setMaterialById(porcelain.id);
    this.scene.executeWhenReady(() => {
      this.draw();
      canvas.dataset.ready = "true";
    });
  }

  private bakedMaterial(uri: string): StandardMaterial {
    const material = new StandardMaterial("baked floor", this.scene);
    material.disableLighting = true;
    material.diffuseColor = Color3.Black();
    material.emissiveTexture = new Texture(uri, this.scene);
    return material;
  }

  draw(): void {
    this.scene.render();
  }

  show(board: LightingBoard, enabled: boolean): void {
    this.ground.position = vector(board.floor);
    this.piece.position = vector(board.piece);
    this.point.position = vector(board.lamp);
    this.point.setEnabled(enabled);
    this.draw();
  }

  previewLamp(x: number): void {
    this.point.position.x = x;
    this.draw();
  }

  previewPiece(x: number): void {
    this.piece.position.x = x;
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
