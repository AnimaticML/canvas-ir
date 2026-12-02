// How far a character's `jawOpen` shape opens the mouth, as an angle about its jaw bone: so the jaw bone, which moves
// the teeth and tongue, opens as far as the shape opens the lips and chin. Measured at load from the points the shape
// moves most, each turning about the jaw's pivot.
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { TransformNode } from "@babylonjs/core/Meshes/transformNode";

/** How many of the points the shape moves most are measured. */
const MOST = 40;

/** Angles outside these, in radians, are taken for a shape that isn't a jaw turning. */
const LEAST_ANGLE = (5 * Math.PI) / 180;

const MOST_ANGLE = (40 * Math.PI) / 180;

/** The angle at `pivot` between where a point was and where it moved. */
const turnedBy = (from: Vector3, to: Vector3, pivot: Vector3): number => {
  const [before, after] = [from.subtract(pivot), to.subtract(pivot)];
  const cosine = Vector3.Dot(before, after) / (before.length() * after.length() || 1);
  return Math.acos(Math.min(1, Math.max(-1, cosine)));
};

/** Each point the mesh's `jawOpen` shape moves, where it was and where it goes, in the mesh's own space. */
const movesOf = (mesh: AbstractMesh): { from: Vector3; to: Vector3 }[] => {
  const manager = mesh.morphTargetManager;
  const target = manager
    ? [...Array(manager.numTargets).keys()]
        .map((k) => manager.getTarget(k))
        .find((each) => each.name.toLowerCase().endsWith("jawopen"))
    : undefined;
  const [base, moved] = [mesh.getVerticesData("position"), target?.getPositions()];
  if (!base || !moved) {
    return [];
  }
  return [...Array(Math.floor(base.length / 3)).keys()].map((k) => ({
    from: Vector3.FromArray(base, k * 3),
    to: Vector3.FromArray(moved, k * 3),
  }));
};

/** How far the `jawOpen` shape turns the mouth about the jaw, in radians; null when there's no such shape to measure. */
export const jawAngle = (meshes: readonly AbstractMesh[], jaw: TransformNode): number | null => {
  const angles = meshes.flatMap((mesh) => {
    const pivot = Vector3.TransformCoordinates(
      jaw.getAbsolutePosition(),
      Matrix.Invert(mesh.getWorldMatrix()),
    );
    const moves = movesOf(mesh).sort(
      (first, second) =>
        second.to.subtract(second.from).length() - first.to.subtract(first.from).length(),
    );
    return moves.slice(0, MOST).map(({ from, to }) => turnedBy(from, to, pivot));
  });
  angles.sort((first, second) => first - second);
  const middle = angles[Math.floor(angles.length / 2)];
  return middle !== undefined && middle >= LEAST_ANGLE && middle <= MOST_ANGLE ? middle : null;
};
