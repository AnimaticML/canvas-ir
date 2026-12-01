// A clip (clip.ts) as glTF 2.0, one self-contained .gltf file: a skeleton of nodes, one per joint and one at the end of
// each last bone, a skin over them so tools build an armature from it (Blender, three.js, Babylon, Unity, Godot), and
// one animation turning each joint and moving the hips; with several people, a skeleton each in one animation. Meters, y up, the person facing +z, as glTF has it.
import type { Clip } from "./clip";
import { add, v } from "./vec";
import type { Vec3 } from "./vec";

const FLOAT = 5126;

interface Accessor {
  readonly bufferView: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: "SCALAR" | "VEC3" | "VEC4" | "MAT4";
  readonly min?: number[];
  readonly max?: number[];
}

/** The binary data, laid end to end, each part a buffer view and an accessor. */
class Data {
  readonly parts: Float32Array[] = [];

  readonly views: { buffer: 0; byteOffset: number; byteLength: number }[] = [];

  readonly accessors: Accessor[] = [];

  private length = 0;

  add(
    values: readonly number[],
    type: Accessor["type"],
    range?: { min: number[]; max: number[] },
  ): number {
    const part = new Float32Array(values);
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: part.byteLength });
    this.accessors.push({
      bufferView: this.views.length - 1,
      componentType: FLOAT,
      count: values.length / width,
      type,
      ...(range ?? {}),
    });
    this.parts.push(part);
    this.length += part.byteLength;
    return this.accessors.length - 1;
  }

  /** All of it as a base64 data URI. */
  uri(): { uri: string; byteLength: number } {
    const bytes = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      bytes.set(new Uint8Array(part.buffer), at);
      at += part.byteLength;
    }
    let text = "";
    for (const byte of bytes) {
      text += String.fromCharCode(byte);
    }
    return { uri: `data:application/octet-stream;base64,${btoa(text)}`, byteLength: this.length };
  }
}

const xyz = (vec: Vec3): number[] => [vec.x, vec.y, vec.z];

/** The joints' nodes, then a node at the end of each last bone; each with its children and its place from its parent. */
const nodesOf = (clip: Clip) => {
  const ends = clip.joints.flatMap((joint, k) =>
    joint.end ? [{ parent: k, offset: joint.end }] : [],
  );
  const all = [
    ...clip.joints.map((joint) => ({
      name: joint.bone,
      parent: joint.parent,
      offset: joint.offset,
    })),
    ...ends.map((end) => ({ name: `${clip.joints[end.parent]?.bone ?? ""}End`, ...end })),
  ];
  return all.map((node, k) => {
    const children = all.flatMap((child, index) => (child.parent === k ? [index] : []));
    return {
      name: node.name,
      translation: xyz(node.offset),
      ...(children.length ? { children } : {}),
    };
  });
};

/** Each node's place at rest in the world, from its parents' offsets. */
const restPlaces = (nodes: readonly { translation: number[]; children?: number[] }[]): Vec3[] => {
  const places: Vec3[] = [];
  const visit = (index: number, from: Vec3) => {
    const node = nodes[index];
    if (!node) {
      return;
    }
    const [x = 0, y = 0, z = 0] = node.translation;
    const here = add(from, v(x, y, z));
    places[index] = here;
    for (const child of node.children ?? []) {
      visit(child, here);
    }
  };
  visit(0, v(0, 0, 0));
  return places;
};

/** The inverse of each node's rest placement, column by column: a translation only, the rest pose being unturned. */
const inverseBinds = (places: readonly Vec3[]): number[] =>
  places.flatMap((place) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -place.x, -place.y, -place.z, 1]);

/** One clip's samplers and channels, its nodes from `first` on and its samplers from `sampled` on. */
const animationOf = (clip: Clip, data: Data, from: { first: number; sampled: number }) => {
  const times = clip.frames.map((_each, k) => k / clip.fps);
  const input = data.add(times, "SCALAR", { min: [0], max: [times.at(-1) ?? 0] });
  const rotations = clip.joints.map((_each, joint) =>
    data.add(
      clip.frames.flatMap((frame) => {
        const quat = frame.rotations[joint] ?? { x: 0, y: 0, z: 0, w: 1 };
        return [quat.x, quat.y, quat.z, quat.w];
      }),
      "VEC4",
    ),
  );
  const roots = data.add(
    clip.frames.flatMap((frame) => xyz(frame.root)),
    "VEC3",
  );
  const samplers = [...rotations, roots].map((output) => ({
    input,
    output,
    interpolation: "LINEAR",
  }));
  const channels = [
    ...rotations.map((_each, node) => ({
      sampler: from.sampled + node,
      target: { node: from.first + node, path: "rotation" },
    })),
    { sampler: from.sampled + rotations.length, target: { node: from.first, path: "translation" } },
  ];
  return { samplers, channels };
};

/** A person's clip and name, for a file of several. */
export interface NamedClip {
  readonly clip: Clip;
  readonly name: string;
}

/** One person's nodes, from `first` on: their skeleton, then a node over it named for them. */
const rigOf = (person: NamedClip, data: Data, first: number) => {
  const own = nodesOf(person.clip);
  const binds = data.add(inverseBinds(restPlaces(own)), "MAT4");
  const nodes = own.map((node) =>
    node.children ? { ...node, children: node.children.map((child) => child + first) } : node,
  );
  const joints = nodes.map((_each, k) => first + k);
  return {
    nodes: [...nodes, { name: person.name, children: [first] }],
    skin: { name: person.name, joints, skeleton: first, inverseBindMatrices: binds },
  };
};

/** Several people's clips as the text of one .gltf file: a skeleton each, all moving in one animation. */
export const toGltfCast = (people: readonly NamedClip[], name = "take"): string => {
  const data = new Data();
  const nodes: object[] = [];
  const skins: object[] = [];
  const samplers: object[] = [];
  const channels: object[] = [];
  const tops: number[] = [];
  for (const person of people) {
    const first = nodes.length;
    const rig = rigOf(person, data, first);
    const moving = animationOf(person.clip, data, { first, sampled: samplers.length });
    nodes.push(...rig.nodes);
    tops.push(nodes.length - 1);
    skins.push(rig.skin);
    samplers.push(...moving.samplers);
    channels.push(...moving.channels);
  }
  return JSON.stringify({
    asset: { version: "2.0", generator: "canvas-ir motion" },
    scene: 0,
    scenes: [{ name, nodes: tops }],
    nodes,
    skins,
    animations: [{ name, samplers, channels }],
    buffers: [data.uri()],
    bufferViews: data.views,
    accessors: data.accessors,
  });
};

/** The clip as the text of a .gltf file. */
export const toGltf = (clip: Clip, name = "take"): string => toGltfCast([{ clip, name }], name);
