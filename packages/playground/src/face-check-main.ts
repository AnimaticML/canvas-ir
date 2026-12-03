import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Engine } from "@babylonjs/core/Engines/engine";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Scene } from "@babylonjs/core/scene";
import { Character, mannequinSpec } from "./motion/character";
import type { FaceSample } from "./motion/face-sample";
import { checkShapes, syntheticFace } from "./motion/face-sample";
import mannequinUrl from "./motion/mannequin.glb" with { type: "file" };
import { element } from "./world/controls";

function showSample(character: Character, sample: FaceSample): void {
  const rig = character.face;
  rig?.apply(syntheticFace(sample));
  element("active-pose", HTMLElement).textContent = sample;
  for (const shape of checkShapes) {
    const weights = rig?.binding(shape) ?? [];
    element(shape, HTMLElement).textContent = weights.length
      ? `Found · weight ${weights.map((value) => value.toFixed(2)).join(", ")}`
      : "Missing";
  }
  const jaw = rig?.jawDegrees();
  element("jaw", HTMLElement).textContent =
    jaw === undefined ? "Missing" : `Found · ${jaw.toFixed(1)}°`;
}

class FaceCheck {
  private readonly engine = new Engine(element("face-canvas", HTMLCanvasElement), true);

  private readonly scene = new Scene(this.engine);

  private readonly camera: FreeCamera;

  private character?: Character;

  constructor() {
    this.scene.useRightHandedSystem = true;
    this.camera = new FreeCamera("face", new Vector3(0, 1.6, 0.4), this.scene);
    this.scene.clearColor = new Color4(0.83, 0.88, 0.88, 1);
    this.camera.minZ = 0.01;
    this.camera.fov = 0.56;
    new HemisphericLight("sky", new Vector3(0.2, 1, 1), this.scene).intensity = 1;
    this.engine.runRenderLoop(() => {
      this.scene.render();
    });
    window.addEventListener("resize", () => {
      this.engine.resize();
    });
    for (const sample of ["neutral", ...checkShapes] as const) {
      element(`pose-${sample}`, HTMLButtonElement).addEventListener("click", () => {
        if (this.character) {
          showSample(this.character, sample);
        }
      });
    }
  }

  async load(url: string): Promise<void> {
    const controls = element("poses", HTMLFieldSetElement);
    const input = element("rig-file", HTMLInputElement);
    controls.disabled = input.disabled = true;
    const status = element("rig-status", HTMLParagraphElement);
    try {
      const next = await Character.load(this.scene, mannequinSpec(url));
      const head = next.faceAnchor();
      if (!head) {
        next.dispose();
        throw new Error("The rig needs a head bone");
      }
      this.character?.dispose();
      this.character = next;
      const target = head.add(new Vector3(0, 0.06, 0));
      this.camera.position.copyFrom(target.add(new Vector3(0, 0, 0.45)));
      this.camera.setTarget(target);
      await this.scene.whenReadyAsync();
      this.scene.render();
      showSample(next, "neutral");
      status.textContent = "";
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
    } finally {
      controls.disabled = this.character === undefined;
      input.disabled = false;
    }
  }
}

const check = new FaceCheck();

const file = element("rig-file", HTMLInputElement);
file.addEventListener("change", () => {
  const model = file.files?.[0];
  file.value = "";
  if (model) {
    const url = URL.createObjectURL(model);
    void check.load(url).finally(() => {
      URL.revokeObjectURL(url);
    });
  }
});

void check.load(mannequinUrl);
