// Things in the world a body can touch: boxes (a table, a seat, a step) and balls, in the same space as where the body
// stands (meters from the camera, x right, y up, z toward the camera; turned level where the camera says which way is
// up). Each tells how far a point is from its surface and which way is out, so a hand or a hip can be kept on it and
// out of it (contact.ts).
import { add, length, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";

export type WorldObject =
  | {
      readonly kind: "box";
      readonly name: string;
      readonly center: Vec3;
      /** Half its size along each axis. */
      readonly half: Vec3;
    }
  | {
      readonly kind: "ball";
      readonly name: string;
      readonly center: Vec3;
      readonly radius: number;
    };

/** How far a point is from an object's surface (less than 0 inside), which way is out, and the nearest surface point. */
export interface Surface {
  readonly distance: number;
  readonly normal: Vec3;
  readonly at: Vec3;
}

const AXES = ["x", "y", "z"] as const;

const boxSurface = (box: Extract<WorldObject, { kind: "box" }>, point: Vec3): Surface => {
  const local = sub(point, box.center);
  const over = v(
    Math.abs(local.x) - box.half.x,
    Math.abs(local.y) - box.half.y,
    Math.abs(local.z) - box.half.z,
  );
  const outside = v(Math.max(over.x, 0), Math.max(over.y, 0), Math.max(over.z, 0));
  const sign = (axis: (typeof AXES)[number]) => (local[axis] < 0 ? -1 : 1);
  if (length(outside) > 0) {
    const toward = v(outside.x * sign("x"), outside.y * sign("y"), outside.z * sign("z"));
    return { distance: length(outside), normal: normalize(toward), at: sub(point, toward) };
  }
  // Inside: out through the nearest face.
  const axis = AXES.reduce<(typeof AXES)[number]>(
    (best, each) => (over[each] > over[best] ? each : best),
    "x",
  );
  const normal = { ...v(0, 0, 0), [axis]: sign(axis) };
  return { distance: over[axis], normal, at: sub(point, scale(normal, over[axis])) };
};

const ballSurface = (ball: Extract<WorldObject, { kind: "ball" }>, point: Vec3): Surface => {
  const out = sub(point, ball.center);
  const normal = normalize(out, v(0, 1, 0));
  return {
    distance: length(out) - ball.radius,
    normal,
    at: add(ball.center, scale(normal, ball.radius)),
  };
};

/** Where a point is from an object's surface. */
export const surfaceOf = (object: WorldObject, point: Vec3): Surface =>
  object.kind === "box" ? boxSurface(object, point) : ballSurface(object, point);

/** The nearest surface of any of the objects to a point, with the object; null with none. */
export const nearestSurface = (
  objects: readonly WorldObject[],
  point: Vec3,
): (Surface & { readonly object: WorldObject }) | null =>
  objects.reduce<(Surface & { object: WorldObject }) | null>((best, object) => {
    const surface = surfaceOf(object, point);
    return !best || surface.distance < best.distance ? { ...surface, object } : best;
  }, null);
