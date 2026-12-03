import { expect, test } from "bun:test";
import { NullEngine } from "@babylonjs/core/Engines/nullEngine";
import { Scene } from "@babylonjs/core/scene";
import type { FaceState } from "@canvas-ir/motion";
import { FACE_SHAPES } from "@canvas-ir/motion";
import { Character, mannequinSpec } from "../src/motion/character";
import type { FaceRig } from "../src/motion/face-rig";
import { syntheticFace } from "../src/motion/face-sample";

const model = new URL("../src/motion/mannequin.glb", import.meta.url);

function apply(rig: FaceRig, weights: Partial<FaceState["weights"]>): void {
  const neutral = syntheticFace("neutral");
  rig.apply({ ...neutral, weights: { ...neutral.weights, ...weights } });
}

async function withMannequin(check: (scene: Scene, rig: FaceRig) => void): Promise<void> {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  scene.useRightHandedSystem = true;
  try {
    const data = Buffer.from(await Bun.file(model).arrayBuffer()).toString("base64");
    const character = await Character.load(scene, mannequinSpec(`data:;base64,${data}`));
    if (!character.face) {
      throw new Error("Expected the bundled face rig to bind");
    }
    check(scene, character.face);
  } finally {
    scene.dispose();
    engine.dispose();
  }
}

function firstVertex(scene: Scene, name: string): readonly number[] {
  const mesh = scene.getMeshByName(name);
  mesh?.skeleton?.prepare(true);
  const data = mesh?.getPositionData(true, true);
  if (!data) {
    throw new Error(`Expected vertices for ${name}`);
  }
  return Array.from(data.slice(0, 3));
}

function checkChannels(_scene: Scene, rig: FaceRig): void {
  expect(FACE_SHAPES.filter((name) => !rig.binding(name).length)).toEqual([]);
  apply(rig, { mouthClose: 1, tongueOut: 1 });
  expect(rig.binding("mouthClose")).toEqual([0, 0]);
  expect(rig.binding("tongueOut")).toEqual([0]);
  apply(rig, { mouthClose: 0.8, tongueOut: 1, jawOpen: 0.25 });
  expect(rig.binding("mouthClose")).toEqual([0.2, 0.2]);
  expect(rig.binding("tongueOut")).toEqual([0.5]);
  expect(rig.jawDegrees()).toBeCloseTo(4.765, 2);
}

test("the bundled mannequin binds every face channel and gates lip closure and tongue by jaw opening", async () => {
  await withMannequin(checkChannels);
});

function checkJawAttachments(scene: Scene, rig: FaceRig): void {
  const followers = ["Lower gums", "Tongue"];
  const stationary = ["Upper gums", "Upper teeth", "Eyeball.L_primitive0"];
  const rest = followers.map((name) => firstVertex(scene, name));
  const upper = stationary.map((name) => firstVertex(scene, name));
  apply(rig, { jawForward: 1 });
  for (const [index, name] of followers.entries()) {
    const [, , before = 0] = rest[index] ?? [];
    const [, , after = 0] = firstVertex(scene, name);
    expect(after - before).toBeCloseTo(0.006, 4);
  }
  expect(stationary.map((name) => firstVertex(scene, name))).toEqual(upper);
}

test("the gums and tongue follow the jaw while the upper mouth and eyes stay in place", async () => {
  await withMannequin(checkJawAttachments);
});

test("the bundled mannequin moves its lower teeth with jaw slides and returns to neutral", async () => {
  await withMannequin((scene, rig) => {
    const [restX = 0, , restZ = 0] = firstVertex(scene, "Lower teeth");
    const upper = firstVertex(scene, "Upper teeth");
    apply(rig, { jawLeft: 1, jawForward: 1 });
    const [leftX = 0, , forwardZ = 0] = firstVertex(scene, "Lower teeth");
    expect(leftX - restX).toBeCloseTo(0.008, 4);
    expect(forwardZ - restZ).toBeCloseTo(0.006, 4);
    expect(firstVertex(scene, "Upper teeth")).toEqual(upper);
    apply(rig, { jawRight: 1, jawOpen: 1 });
    const [rightX = 0] = firstVertex(scene, "Lower teeth");
    expect(rightX - restX).toBeCloseTo(-0.008, 4);
    expect(rig.jawDegrees()).toBeGreaterThan(18);
    rig.apply(undefined);
    expect(rig.jawDegrees()).toBeCloseTo(0, 3);
    expect(firstVertex(scene, "Lower teeth")[0]).toBeCloseTo(restX, 5);
  });
});
