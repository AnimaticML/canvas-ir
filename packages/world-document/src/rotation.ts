import type { TableNode } from "ml-collab-codec";
import { diagnostic } from "./model";
import type { Issue, WorldPosition, WorldRotation } from "./model";

type Quaternion = {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
};

const QUATERNION = ["x", "y", "z", "w"] as const;

function isAngle(rotation: WorldRotation): rotation is { readonly angle: number } {
  return "angle" in rotation;
}

function wrongShape(
  space: "2d" | "3d",
  raw: Readonly<Record<string, unknown>>,
): string | undefined {
  const keys = Object.keys(raw);
  if (space === "2d") {
    return keys.length === 1 && typeof raw.angle === "number"
      ? undefined
      : "A 2D rotation is an angle";
  }
  const complete = keys.length === 4 && QUATERNION.every((key) => typeof raw[key] === "number");
  const length = complete ? Math.hypot(...QUATERNION.map((key) => raw[key] as number)) : 0;
  return length > 0 ? undefined : "A 3D rotation is a quaternion of x, y, z and w, not all zero";
}

/** The entity's authored rotation, or the issue with it. */
export function rotationOf(
  row: TableNode,
  space: "2d" | "3d",
): { rotation?: WorldRotation; issue?: ReturnType<typeof diagnostic> } {
  const raw = row.props.rotation as Readonly<Record<string, unknown>> | undefined;
  if (raw === undefined) {
    return {};
  }
  const problem = wrongShape(space, raw);
  if (problem !== undefined) {
    const issue: Issue = { code: "invalidValue", message: problem };
    return { issue: diagnostic(row, "rotation", issue) };
  }
  return { rotation: raw as unknown as WorldRotation };
}

function unit(rotation: Quaternion): Quaternion {
  const length = Math.hypot(rotation.x, rotation.y, rotation.z, rotation.w);
  return {
    x: rotation.x / length,
    y: rotation.y / length,
    z: rotation.z / length,
    w: rotation.w / length,
  };
}

function multiply(first: Quaternion, second: Quaternion): Quaternion {
  return {
    w: first.w * second.w - first.x * second.x - first.y * second.y - first.z * second.z,
    x: first.w * second.x + first.x * second.w + first.y * second.z - first.z * second.y,
    y: first.w * second.y - first.x * second.z + first.y * second.w + first.z * second.x,
    z: first.w * second.z + first.x * second.y - first.y * second.x + first.z * second.w,
  };
}

/** The rotation of a child turned by `own` in a frame turned by `parent`. */
export function compose(parent: WorldRotation | undefined, own: WorldRotation | undefined) {
  if (!parent || !own) {
    return own ?? parent;
  }
  if (isAngle(parent) && isAngle(own)) {
    return { angle: parent.angle + own.angle };
  }
  return isAngle(parent) || isAngle(own) ? own : multiply(unit(parent), unit(own));
}

/** An offset in a frame turned by `rotation`, in the parent's axes. */
export function rotate(offset: WorldPosition, rotation: WorldRotation | undefined): WorldPosition {
  if (!rotation) {
    return offset;
  }
  if (isAngle(rotation)) {
    const [cos, sin] = [Math.cos(rotation.angle), Math.sin(rotation.angle)];
    return { ...offset, x: offset.x * cos - offset.y * sin, y: offset.x * sin + offset.y * cos };
  }
  const turn = unit(rotation);
  const point = { x: offset.x, y: offset.y, z: offset.z ?? 0, w: 0 };
  const inverse = { x: -turn.x, y: -turn.y, z: -turn.z, w: turn.w };
  const { x, y, z } = multiply(multiply(turn, point), inverse);
  return { x, y, z };
}
