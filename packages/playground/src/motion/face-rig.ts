// A character's face driven by the solved face (FaceState in packages/motion): each of its shapes named as one of
// ARKit's 52 set to that shape's weight, and where the character has them, a jaw bone opened by `jawOpen` as far as
// its `jawOpen` shape opens the mouth (for the teeth and tongue) and eye bones turned by the eyes' look weights. Bones
// are turned about the character's own rest axes (its left, up and ahead), so how they point inside the file doesn't
// matter: only that each hangs from the head. See docs/face-rig.md for what a character needs.
import type { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import type { MorphTarget } from "@babylonjs/core/Morph/morphTarget";
import { FACE_SHAPES, IDENTITY, axisAngle, conjugate, qmul, v } from "@canvas-ir/motion";
import type { FaceShape, FaceState, Quat, Retarget } from "@canvas-ir/motion";
import { expressionWeight, faceControls, faceWeight, slide } from "./face-controls";
import type { FaceControls } from "./face-controls";
import { jawAngle } from "./jaw-angle";

/**
 * How far the jaw opens at `jawOpen` 1 when no `jawOpen` shape says (jaw-angle.ts), and how far the eyes turn at full
 * look weights, in radians.
 */
const JAW = (22 * Math.PI) / 180;

const EYE_ACROSS = (30 * Math.PI) / 180;

const EYE_UP = (25 * Math.PI) / 180;

/** The bones' names, as docs/face-rig.md asks for them. */
const BONES = { jaw: "jaw", leftEye: "eye.L", rightEye: "eye.R" } as const;

/** A bone turned from its rest by a turn in rest space: its rest, and its parent's, in the character's world. */
interface Turned {
  readonly node: TransformNode;
  readonly rest: Quat;
  readonly parentRest: Quat;
  readonly restPosition: Vector3;
}

const SHAPE_NAMES = new Map<string, FaceShape>(
  FACE_SHAPES.map((shape) => [shape.toLowerCase(), shape]),
);

/** The ARKit shape a morph target is, by its name: as is, or after a prefix such as "Face." or "head_". */
const shapeOf = (name: string): FaceShape | undefined => {
  const bare = name.toLowerCase();
  return SHAPE_NAMES.get(bare) ?? SHAPE_NAMES.get(bare.split(/[.:_|]/u).at(-1) ?? "");
};

/** Every morph target on these meshes. */
const allTargets = (meshes: readonly AbstractMesh[]): MorphTarget[] =>
  meshes.flatMap((mesh) => {
    const manager = mesh.morphTargetManager;
    return manager ? [...Array(manager.numTargets).keys()].map((k) => manager.getTarget(k)) : [];
  });

/** The targets named as ARKit's shapes, by shape: a shape split across meshes is on several. */
const targetsOf = (meshes: readonly AbstractMesh[]): Map<FaceShape, MorphTarget[]> => {
  const targets = new Map<FaceShape, MorphTarget[]>();
  for (const target of allTargets(meshes)) {
    const shape = shapeOf(target.name);
    if (shape) {
      targets.set(shape, [...(targets.get(shape) ?? []), target]);
    }
  }
  return targets;
};

/** The look weights as a turn in rest space: across (positive toward the character's left, +x) and up. */
const eyeTurn = (weights: FaceState["weights"], side: "Left" | "Right"): Quat => {
  const outward = side === "Left" ? 1 : -1;
  const across =
    (weights[`eyeLookOut${side}`] - weights[`eyeLookIn${side}`]) * outward * EYE_ACROSS;
  const upward = (weights[`eyeLookUp${side}`] - weights[`eyeLookDown${side}`]) * EYE_UP;
  return qmul(axisAngle(v(0, 1, 0), across), axisAngle(v(1, 0, 0), -upward));
};

/** How the rig's face bones are turned: a turn in the body's rest space as the rig's, and how far the jaw opens. */
interface Turning {
  readonly toRig: (turned: Quat) => Quat;
  readonly jaw: number;
  readonly controls: FaceControls;
}

type FaceRest = Pick<Retarget, "rig" | "inRigRest">;

export class FaceRig {
  private constructor(
    private readonly targets: ReadonlyMap<FaceShape, readonly MorphTarget[]>,
    private readonly bones: Partial<Record<keyof typeof BONES, Turned>>,
    private readonly turning: Turning,
  ) {}

  /** The character's face: its shapes and face bones; null when it has none. */
  static of(
    meshes: readonly AbstractMesh[],
    nodes: ReadonlyMap<string, TransformNode>,
    retarget: FaceRest,
  ): FaceRig | null {
    const targets = targetsOf(meshes);
    const bones = bonesOf(nodes, retarget);
    if (!targets.size && !Object.keys(bones).length) {
      return null;
    }
    const jaw = bones.jaw && jawAngle(meshes, bones.jaw.node);
    const toRig = (turned: Quat) => retarget.inRigRest(turned);
    const controls = faceControls(bones.jaw?.node);
    return new FaceRig(targets, bones, { toRig, jaw: jaw ?? JAW, controls });
  }

  /** What of a face the character has, for the details panel: how many of the 52 shapes, and which bones. */
  describe(): string {
    const bones = Object.keys(this.bones).map((key) => BONES[key as keyof typeof BONES]);
    const count = `${String(this.targets.size)} of the ${String(FACE_SHAPES.length)} shapes`;
    return bones.length ? `${count}; bones ${bones.join(", ")}` : count;
  }

  binding(shape: FaceShape): readonly number[] {
    return (this.targets.get(shape) ?? []).map(({ influence }) => influence);
  }

  jawDegrees(): number | undefined {
    const bone = this.bones.jaw;
    const posed = bone?.node.rotationQuaternion;
    if (!bone || !posed) {
      return undefined;
    }
    const rest = qmul(conjugate(bone.parentRest), bone.rest);
    const dot = posed.x * rest.x + posed.y * rest.y + posed.z * rest.z + posed.w * rest.w;
    return (Math.acos(Math.min(1, Math.abs(dot))) * 360) / Math.PI;
  }

  /** Sets the face as solved, or at rest without one; after the body is posed, before its world is worked out. */
  apply(face: FaceState | undefined): void {
    for (const [shape, targets] of this.targets) {
      const weight = expressionWeight(shape, face?.weights, this.turning.controls);
      for (const target of targets) {
        target.influence = weight;
      }
    }
    this.turnBones(face?.weights);
  }

  /** The jaw opened, and the eyes turned where they look: each in the body's rest space, turned as the rig's. */
  private turnBones(weights: FaceState["weights"] | undefined): void {
    const { jaw, leftEye, rightEye } = this.bones;
    const { toRig, controls } = this.turning;
    if (jaw) {
      turn(jaw, toRig(axisAngle(v(1, 0, 0), faceWeight(weights, "jawOpen") * this.turning.jaw)));
      if (controls.jawSlide) {
        jaw.node.position.copyFrom(jaw.restPosition).addInPlace(slide(controls.jawSlide, weights));
      }
    }
    this.turnEye(leftEye, weights, "Left");
    this.turnEye(rightEye, weights, "Right");
  }

  private turnEye(
    bone: Turned | undefined,
    weights: FaceState["weights"] | undefined,
    side: "Left" | "Right",
  ): void {
    if (bone) {
      turn(bone, weights ? this.turning.toRig(eyeTurn(weights, side)) : IDENTITY);
    }
  }
}

/** The face bones the rig has, each with its rest and its parent's. */
const bonesOf = (
  nodes: ReadonlyMap<string, TransformNode>,
  retarget: FaceRest,
): FaceRig["bones"] => {
  const restOf = (name: string) => retarget.rig.bones.find((bone) => bone.name === name);
  return Object.fromEntries(
    Object.entries(BONES).flatMap(([key, name]) => {
      const [node, bone] = [nodes.get(name), restOf(name)];
      const parent = bone?.parent ? restOf(bone.parent) : undefined;
      return node && bone && parent
        ? [
            [
              key,
              {
                node,
                rest: bone.rest.q,
                parentRest: parent.rest.q,
                restPosition: node.position.clone(),
              },
            ],
          ]
        : [];
    }),
  );
};

/** Turns a bone from its rest by `turned`, in rest space, relative to its parent as it hangs at rest from the head. */
const turn = (bone: Turned, turned: Quat): void => {
  const local = qmul(conjugate(bone.parentRest), qmul(turned, bone.rest));
  bone.node.rotationQuaternion?.set(local.x, local.y, local.z, local.w);
};
