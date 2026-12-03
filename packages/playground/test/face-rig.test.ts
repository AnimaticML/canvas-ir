import { expect, test } from "bun:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import { MorphTargetManager } from "@babylonjs/core/Morph/morphTargetManager";
import { Scene } from "@babylonjs/core/scene";
import { FaceRig } from "../src/motion/face-rig";
import { syntheticFace } from "../src/motion/face-sample";

test("the face check applies one blink and reports missing controls on a partial rig", () => {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  try {
    const mesh = new Mesh("partial", scene);
    mesh.morphTargetManager = new MorphTargetManager(scene);
    mesh.morphTargetManager.addTarget(new MorphTarget("Face.EyeBlinkLeft", 0, scene));
    mesh.morphTargetManager.addTarget(new MorphTarget("mouthClose", 0, scene));
    const rig = FaceRig.of([mesh], new Map(), { rig: { bones: [] }, inRigRest: (turn) => turn });
    if (!rig) {
      throw new Error("Expected the partial rig to bind");
    }
    rig.apply(syntheticFace("eyeBlinkLeft"));
    expect(rig.binding("eyeBlinkLeft")).toEqual([1]);
    expect(rig.binding("eyeBlinkRight")).toEqual([]);
    expect(rig.jawDegrees()).toBeUndefined();
    rig.apply(syntheticFace("eyeBlinkRight"));
    expect(rig.binding("eyeBlinkLeft")).toEqual([0]);
    const neutral = syntheticFace("neutral");
    rig.apply({ ...neutral, weights: { ...neutral.weights, mouthClose: 0.5 } });
    expect(rig.binding("mouthClose")).toEqual([0.5]);
    expect(rig.binding("eyeBlinkLeft")).toEqual([0]);
  } finally {
    scene.dispose();
    engine.dispose();
  }
});
