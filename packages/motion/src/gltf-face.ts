// A clip's face in glTF (gltf.ts): glTF animates expressions as a mesh's morph target weights, so the face comes as a
// placeholder mesh, one small triangle under the head joint, with a target for each of ARKit's 52 shapes (face.ts),
// named in `extras.targetNames` as Blender, three.js and Babylon read them, and its weights animated each frame. A tool
// takes the weights from it by name onto a face rigged with the same shapes.
import type { Clip } from "./clip";
import { FACE_SHAPES } from "./face";
import type { Data } from "./gltf-data";

/** The placeholder triangle's size, in meters. */
const SIZE = 0.01;

/** The face's node, mesh, sampler and channel (its node to fill in); null when the clip has no face. */
export const faceOf = (clip: Clip, data: Data, at: { sampled: number; mesh: number }) => {
  if (!clip.frames.some((frame) => frame.face)) {
    return null;
  }
  const corners = [0, 0, 0, SIZE, 0, 0, 0, SIZE, 0];
  const position = data.add(corners, "VEC3", { min: [0, 0, 0], max: [SIZE, SIZE, 0] });
  const still = data.add(Array<number>(corners.length).fill(0), "VEC3", {
    min: [0, 0, 0],
    max: [0, 0, 0],
  });
  const weights = FACE_SHAPES.map(() => 0);
  const mesh = {
    name: "face",
    primitives: [
      { attributes: { POSITION: position }, targets: FACE_SHAPES.map(() => ({ POSITION: still })) },
    ],
    weights,
    extras: { targetNames: [...FACE_SHAPES] },
  };
  const times = clip.frames.map((_each, k) => k / clip.fps);
  const input = data.add(times, "SCALAR", { min: [0], max: [times.at(-1) ?? 0] });
  const output = data.add(
    clip.frames.flatMap((frame) => FACE_SHAPES.map((_shape, k) => frame.face?.[k] ?? 0)),
    "SCALAR",
  );
  return {
    node: { name: "face", mesh: at.mesh },
    mesh,
    sampler: { input, output, interpolation: "LINEAR" },
    channel: { sampler: at.sampled },
  };
};
