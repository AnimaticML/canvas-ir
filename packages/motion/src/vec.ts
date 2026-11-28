// Small vector and rotation math, kept here so the package needs no engine. Plain objects in, new objects out.
import { nth } from "./nth";

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** A rotation as a unit quaternion. */
export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

export const v = (x: number, y: number, z: number): Vec3 => ({ x, y, z });

export const ZERO: Vec3 = v(0, 0, 0);

export const add = (vecA: Vec3, vecB: Vec3): Vec3 =>
  v(vecA.x + vecB.x, vecA.y + vecB.y, vecA.z + vecB.z);

export const sub = (vecA: Vec3, vecB: Vec3): Vec3 =>
  v(vecA.x - vecB.x, vecA.y - vecB.y, vecA.z - vecB.z);

export const scale = (vec: Vec3, k: number): Vec3 => v(vec.x * k, vec.y * k, vec.z * k);

export const dot = (vecA: Vec3, vecB: Vec3): number =>
  vecA.x * vecB.x + vecA.y * vecB.y + vecA.z * vecB.z;

export const cross = (vecA: Vec3, vecB: Vec3): Vec3 =>
  v(
    vecA.y * vecB.z - vecA.z * vecB.y,
    vecA.z * vecB.x - vecA.x * vecB.z,
    vecA.x * vecB.y - vecA.y * vecB.x,
  );

export const length = (vec: Vec3): number => Math.hypot(vec.x, vec.y, vec.z);

export const distance = (vecA: Vec3, vecB: Vec3): number => length(sub(vecA, vecB));

export const normalize = (vec: Vec3, fallback: Vec3 = v(0, 1, 0)): Vec3 => {
  const magnitude = length(vec);
  return magnitude > 1e-9 ? scale(vec, 1 / magnitude) : fallback;
};

export const lerp = (vecA: Vec3, vecB: Vec3, t: number): Vec3 =>
  v(vecA.x + (vecB.x - vecA.x) * t, vecA.y + (vecB.y - vecA.y) * t, vecA.z + (vecB.z - vecA.z) * t);

export const mid = (vecA: Vec3, vecB: Vec3): Vec3 => lerp(vecA, vecB, 0.5);

export const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };

export const qmul = (quatA: Quat, quatB: Quat): Quat => ({
  x: quatA.w * quatB.x + quatA.x * quatB.w + quatA.y * quatB.z - quatA.z * quatB.y,
  y: quatA.w * quatB.y - quatA.x * quatB.z + quatA.y * quatB.w + quatA.z * quatB.x,
  z: quatA.w * quatB.z + quatA.x * quatB.y - quatA.y * quatB.x + quatA.z * quatB.w,
  w: quatA.w * quatB.w - quatA.x * quatB.x - quatA.y * quatB.y - quatA.z * quatB.z,
});

export const conjugate = (quat: Quat): Quat => ({ x: -quat.x, y: -quat.y, z: -quat.z, w: quat.w });

export const rotate = (quat: Quat, vec: Vec3): Vec3 => {
  // p' = q p q*, expanded.
  const translateX = 2 * (quat.y * vec.z - quat.z * vec.y);
  const translateY = 2 * (quat.z * vec.x - quat.x * vec.z);
  const value = 2 * (quat.x * vec.y - quat.y * vec.x);
  return v(
    vec.x + quat.w * translateX + (quat.y * value - quat.z * translateY),
    vec.y + quat.w * translateY + (quat.z * translateX - quat.x * value),
    vec.z + quat.w * value + (quat.x * translateY - quat.y * translateX),
  );
};

export const axisAngle = (axis: Vec3, angle: number): Quat => {
  const vec = normalize(axis);
  const value = Math.sin(angle / 2);
  return { x: vec.x * value, y: vec.y * value, z: vec.z * value, w: Math.cos(angle / 2) };
};

/** The angle of a rotation, in radians, 0 to π. */
export const angleOf = (quat: Quat): number => 2 * Math.acos(Math.min(1, Math.abs(quat.w)));

/** The angle between two rotations, in radians. */
export const angleBetween = (quatA: Quat, quatB: Quat): number =>
  angleOf(qmul(conjugate(quatA), quatB));

/** The rotation of a rotation matrix, given by rows, from whichever of its diagonal terms is largest. */
const fromMatrix = (rows: readonly [Vec3, Vec3, Vec3]): Quat => {
  const [row0, row1, row2] = rows;
  const trace = row0.x + row1.y + row2.z;
  if (trace > 0) {
    const scale = 0.5 / Math.sqrt(trace + 1);
    return {
      w: 0.25 / scale,
      x: (row2.y - row1.z) * scale,
      y: (row0.z - row2.x) * scale,
      z: (row1.x - row0.y) * scale,
    };
  }
  if (row0.x > row1.y && row0.x > row2.z) {
    const scale = 2 * Math.sqrt(1 + row0.x - row1.y - row2.z);
    return {
      w: (row2.y - row1.z) / scale,
      x: 0.25 * scale,
      y: (row0.y + row1.x) / scale,
      z: (row0.z + row2.x) / scale,
    };
  }
  if (row1.y > row2.z) {
    const scale = 2 * Math.sqrt(1 + row1.y - row0.x - row2.z);
    return {
      w: (row0.z - row2.x) / scale,
      x: (row0.y + row1.x) / scale,
      y: 0.25 * scale,
      z: (row1.z + row2.y) / scale,
    };
  }
  const scale = 2 * Math.sqrt(1 + row2.z - row0.x - row1.y);
  return {
    w: (row1.x - row0.y) / scale,
    x: (row0.z + row2.x) / scale,
    y: (row1.z + row2.y) / scale,
    z: 0.25 * scale,
  };
};

/** The rotation whose x, y and z axes are the given orthonormal axes. */
export const fromAxes = (x: Vec3, y: Vec3, z: Vec3): Quat =>
  qnormalize(
    fromMatrix([
      { x: x.x, y: y.x, z: z.x },
      { x: x.y, y: y.y, z: z.y },
      { x: x.z, y: y.z, z: z.z },
    ]),
  );

/**
 * A frame whose y axis points along `along` and whose x axis is as near `side` as it can be while square to it: how a
 * bone is oriented, its length along y and the side hint (the hinge axis, the shoulders' line) fixing its twist.
 */
export const frame = (along: Vec3, side: Vec3): Quat => {
  const y = normalize(along);
  let z = cross(side, y);
  if (length(z) < 1e-6) {
    z = cross(Math.abs(y.x) < 0.9 ? v(1, 0, 0) : v(0, 0, 1), y);
  }
  const vec = normalize(z);
  const x = cross(y, vec);
  return fromAxes(x, y, vec);
};

export const qnormalize = (quat: Quat): Quat => {
  const magnitude = Math.hypot(quat.x, quat.y, quat.z, quat.w) || 1;
  return {
    x: quat.x / magnitude,
    y: quat.y / magnitude,
    z: quat.z / magnitude,
    w: quat.w / magnitude,
  };
};

export const slerp = (quatA: Quat, quatB: Quat, t: number): Quat => {
  let valueD = quatA.x * quatB.x + quatA.y * quatB.y + quatA.z * quatB.z + quatA.w * quatB.w;
  const quatBb = valueD < 0 ? { x: -quatB.x, y: -quatB.y, z: -quatB.z, w: -quatB.w } : quatB;
  valueD = Math.abs(valueD);
  if (valueD > 0.9995) {
    return qnormalize({
      x: quatA.x + (quatBb.x - quatA.x) * t,
      y: quatA.y + (quatBb.y - quatA.y) * t,
      z: quatA.z + (quatBb.z - quatA.z) * t,
      w: quatA.w + (quatBb.w - quatA.w) * t,
    });
  }
  const valueTh = Math.acos(valueD);
  const valueS = Math.sin(valueTh);
  const valueKa = Math.sin((1 - t) * valueTh) / valueS;
  const valueKb = Math.sin(t * valueTh) / valueS;
  return {
    x: quatA.x * valueKa + quatBb.x * valueKb,
    y: quatA.y * valueKa + quatBb.y * valueKb,
    z: quatA.z * valueKa + quatBb.z * valueKb,
    w: quatA.w * valueKa + quatBb.w * valueKb,
  };
};

export const median = (values: readonly number[]): number => {
  if (values.length === 0) {
    return NaN;
  }
  const valuesS = [...values].sort((valueA, valueB) => valueA - valueB);
  const value = valuesS.length >> 1;
  return valuesS.length % 2
    ? nth(valuesS, value)
    : (nth(valuesS, value - 1) + nth(valuesS, value)) / 2;
};
