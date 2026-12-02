// Where the 3D view looks, so everyone shows: the middle of where they all are, and far enough back that the one
// furthest from it still fits, with some room either side.
import type { Body, Vec3 } from "@canvas-ir/motion";

/** How far back the view is with one person, in meters. */
const NEAR = 3.2;

/** How far back per meter of half-width to show: the view's field is about 45° across. */
const BACK = 2.4;

/** Room either side of the furthest person, in meters. */
const ROOM = 0.5;

/** Where someone is over a take: the mean of their roots where they were seen. */
export const meanRoot = (bodies: readonly (Body | null | undefined)[]): Vec3 | null => {
  const roots = bodies.flatMap((body) => (body?.seen && body.root ? [body.root] : []));
  if (!roots.length) {
    return null;
  }
  const mean = (axis: "x" | "y" | "z") =>
    roots.reduce((sum, root) => sum + root[axis], 0) / roots.length;
  return { x: mean("x"), y: mean("y"), z: mean("z") };
};

/** The middle of where everyone is, and how far back to look at it from. */
export const framing = (
  where: readonly Vec3[],
  fallback: Vec3,
): { target: Vec3; radius: number } => {
  const [first] = where;
  if (!first) {
    return { target: fallback, radius: NEAR };
  }
  const mean = (axis: "x" | "y" | "z") =>
    where.reduce((sum, root) => sum + root[axis], 0) / where.length;
  const target = { x: mean("x"), y: mean("y"), z: mean("z") };
  const spread = Math.max(...where.map((root) => Math.hypot(root.x - target.x, root.z - target.z)));
  return { target, radius: Math.max(NEAR, BACK * (spread + ROOM)) };
};
