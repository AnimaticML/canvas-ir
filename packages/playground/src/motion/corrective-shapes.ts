// The corrective shapes on a loaded character: each pose, the shapes' weights are worked out from the bones' turns
// (correctives.ts) and set on every mesh that has them, as Blender's drivers would have.
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { compileCorrectives, correctiveWeights, localX } from "./correctives";
import type { Compiled, CorrectiveSpec, Quat } from "./correctives";

const quatOf = (node: TransformNode): Quat => {
  const turn = node.rotationQuaternion;
  return turn ? { x: turn.x, y: turn.y, z: turn.z, w: turn.w } : { x: 0, y: 0, z: 0, w: 1 };
};

/** Every morph target on `meshes` that `wanted` names, by name: a shape split across primitives is on several. */
const targetsOf = (
  meshes: readonly AbstractMesh[],
  wanted: (name: string) => boolean,
): Map<string, MorphTarget[]> => {
  const targets = new Map<string, MorphTarget[]>();
  const all = meshes.flatMap((mesh) => {
    const manager = mesh.morphTargetManager;
    return manager ? [...Array(manager.numTargets).keys()].map((k) => manager.getTarget(k)) : [];
  });
  for (const target of all.filter((each) => wanted(each.name))) {
    targets.set(target.name, [...(targets.get(target.name) ?? []), target]);
  }
  return targets;
};

export class CorrectiveShapes {
  /** The weights set by the last pose, by shape. */
  weights = new Map<string, number>();

  private constructor(
    private readonly compiled: Compiled,
    private readonly bones: ReadonlyMap<string, { node: TransformNode; rest: Quat }>,
    private readonly targets: ReadonlyMap<string, readonly MorphTarget[]>,
  ) {}

  /** The shapes `spec` drives, on `meshes`, read against the bones as they stand now (their rest); null if none is there. */
  static of(
    spec: CorrectiveSpec,
    meshes: readonly AbstractMesh[],
    nodes: ReadonlyMap<string, TransformNode>,
  ): CorrectiveShapes | null {
    const targets = targetsOf(meshes, (name) => Object.hasOwn(spec.morphs, name));
    if (targets.size === 0) {
      return null;
    }
    const bones = new Map([...nodes].map(([name, node]) => [name, { node, rest: quatOf(node) }]));
    return new CorrectiveShapes(compileCorrectives(spec), bones, targets);
  }

  /** Sets the shapes for the bones as they are posed now; `controls` are the shapes' manual inputs, such as seatedSupport. */
  apply(controls: Readonly<Record<string, number>> = {}): void {
    const angle = (name: string): number => {
      const bone = this.bones.get(name);
      return bone ? localX(bone.rest, quatOf(bone.node)) : 0;
    };
    this.weights = correctiveWeights(this.compiled, angle, controls);
    for (const [name, weight] of this.weights) {
      for (const target of this.targets.get(name) ?? []) {
        target.influence = weight;
      }
    }
  }
}
