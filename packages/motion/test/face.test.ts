import { expect, test } from "bun:test";
import { clipOf } from "../src/clip";
import { FACE_SHAPES, headTurn } from "../src/face";
import { FaceFilter } from "../src/face-solve";
import { toGltf } from "../src/gltf";
import { SCRIPTS } from "../src/scripts";
import { solveTake } from "../src/solve";
import { synthesize } from "../src/synthetic";
import { loadTake, saveTake } from "../src/take-save";
import { IDENTITY, angleBetween, axisAngle, qmul, v } from "../src/vec";
import { ASPECT, faceSeen } from "./synth-face";

const DEG = Math.PI / 180;

test("face: the head's turn is told from the face's points, which way and how far", () => {
  for (const turn of [
    IDENTITY,
    axisAngle(v(0, 1, 0), 35 * DEG),
    axisAngle(v(1, 0, 0), -20 * DEG),
    qmul(axisAngle(v(0, 1, 0), -40 * DEG), axisAngle(v(0, 0, 1), 15 * DEG)),
  ]) {
    const told = headTurn(faceSeen(turn), ASPECT);
    expect(told && angleBetween(told, turn) / DEG).toBeLessThan(1);
  }
});

test("face: a blink comes through the smoothing within two frames, and the face is let go after it is lost", () => {
  const filter = new FaceFilter();
  const view = { aspect: ASPECT, turn: IDENTITY };
  const weights = [0, 0, 0, 1, 1, 0].map(
    (blink, k) =>
      filter.next(faceSeen(IDENTITY, { eyeBlinkLeft: blink }), k * 33, view)?.weights
        .eyeBlinkLeft ?? -1,
  );
  expect(weights[4]).toBeGreaterThan(0.8);
  expect(filter.next(undefined, 6 * 33, view)).toBeDefined();
  expect(filter.next(undefined, 20 * 33, view)).toBeUndefined();
});

/** A take of the wave, its face turned 30° and its jaw opening and closing. */
const takeWithFace = () => {
  const script = SCRIPTS.find((each) => each.name === "Wave") ?? SCRIPTS[0];
  if (!script) {
    throw new Error("no script");
  }
  const { take } = synthesize(script, { fps: 30 });
  const frames = take.frames.map((frame, k) => ({
    ...frame,
    face: faceSeen(TURNED, { jawOpen: (k % 10) / 10 }),
  }));
  return { ...take, frames };
};

const TURNED = axisAngle(v(0, 1, 0), 30 * DEG);

test("face: kept in takes and solved with the body", () => {
  const back = loadTake(saveTake(takeWithFace()));
  expect(back.frames[3]?.face?.weights[FACE_SHAPES.indexOf("jawOpen")]).toBeCloseTo(0.3, 2);
  const head = solveTake(back)[20]?.face?.head ?? IDENTITY;
  expect(angleBetween(head, TURNED) / DEG).toBeLessThan(2);
});

test("face: exported in glTF as a head joint and morph target weights by ARKit's names", () => {
  const clip = clipOf(solveTake(takeWithFace()), 30);
  expect(clip.joints.at(-1)?.bone).toBe("head");
  expect(clip.frames[5]?.face?.length).toBe(FACE_SHAPES.length);
  const gltf = JSON.parse(toGltf(clip)) as {
    meshes: { extras: { targetNames: string[] } }[];
    animations: { channels: { target: { path: string } }[] }[];
  };
  expect(gltf.meshes[0]?.extras.targetNames).toEqual([...FACE_SHAPES]);
  const paths = gltf.animations[0]?.channels.map((channel) => channel.target.path);
  expect(paths).toContain("weights");
});
