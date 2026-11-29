// Where the body stands from the camera: the move that lays its points over where the image saw them.
import type { Landmark } from "./landmarks";
import type { Setup } from "./setups";
import type { CameraInfo } from "./take";
import { v } from "./vec";
import type { Vec3 } from "./vec";
import { nth } from "./nth";

/** The inverse of a 3×3 matrix, given row by row, applied to `values`; null when it has none. */
const solve3 = (matrix: readonly number[], values: readonly number[]): Vec3 | null => {
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = matrix as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const det =
    m00 * (m11 * m22 - m12 * m21) - m01 * (m10 * m22 - m12 * m20) + m02 * (m10 * m21 - m11 * m20);
  if (Math.abs(det) < 1e-12) {
    return null;
  }
  const inv = [
    m11 * m22 - m12 * m21,
    m02 * m21 - m01 * m22,
    m01 * m12 - m02 * m11,
    m12 * m20 - m10 * m22,
    m00 * m22 - m02 * m20,
    m02 * m10 - m00 * m12,
    m10 * m21 - m11 * m20,
    m01 * m20 - m00 * m21,
    m00 * m11 - m01 * m10,
  ];
  const x = (k: number) =>
    (nth(inv, k * 3) * nth(values, 0) +
      nth(inv, k * 3 + 1) * nth(values, 1) +
      nth(inv, k * 3 + 2) * nth(values, 2)) /
    det;
  return v(x(0), x(1), x(2));
};

/** Normal equations, AᵀA x = Aᵀb, built a row at a time. */
class Normal {
  readonly matrix = [0, 0, 0, 0, 0, 0, 0, 0, 0];

  readonly values = [0, 0, 0];

  rows = 0;

  row(coefficients: readonly [number, number, number], value: number): void {
    coefficients.forEach((rowValue, i) => {
      this.values[i] = nth(this.values, i) + rowValue * value;
      coefficients.forEach((columnValue, k) => {
        this.matrix[i * 3 + k] = nth(this.matrix, i * 3 + k) + rowValue * columnValue;
      });
    });
    this.rows++;
  }
}

/** What the image and the tracker saw: image points, the body's points in meters around the hips, and how surely. */
export interface RootSight {
  readonly image: readonly Landmark[];
  readonly body: readonly Vec3[];
  /** How visible a point must be to count; default 0.5. */
  readonly visible?: number;
  /** The tracker's own points, whose visibility counts when given. */
  readonly raw?: readonly Landmark[] | undefined;
}

/** A pinhole camera's focal length, in widths of the image, and its height over its width. */
export const projection = (camera: CameraInfo, setup: Setup) => {
  const fov = ((camera.fov ?? setup.fov) * Math.PI) / 180;
  return { focalX: 0.5 / Math.tan(fov / 2), aspect: camera.height / camera.width };
};

/** Whether point `i` was seen surely enough to count. */
const counts = (sight: RootSight, i: number): boolean =>
  (sight.raw?.[i]?.visibility ?? nth(sight.image, i).visibility ?? 1) >= (sight.visible ?? 0.5);

/**
 * Where the middle of the hips is from the camera: the translation that best lays the body's points (in meters around
 * the hips) over where the image saw them, through a pinhole camera of the given field of view. A least-squares solve
 * of the projection equations, linear in the translation.
 */
export const placeRoot = (sight: RootSight, camera: CameraInfo, setup: Setup): Vec3 | null => {
  const { image, body } = sight;
  const { focalX, aspect } = projection(camera, setup);
  const normal = new Normal();
  for (let i = 0; i < Math.min(image.length, body.length); i++) {
    if (!counts(sight, i)) {
      continue;
    }
    const point = nth(body, i);
    const across = nth(image, i).x - 0.5;
    const down = (nth(image, i).y - 0.5) * aspect;
    normal.row([focalX, 0, across], -across * point.z - focalX * point.x);
    normal.row([0, focalX, -down], down * point.z - focalX * point.y);
  }
  if (normal.rows < 6) {
    return null;
  }
  const vec = solve3(normal.matrix, normal.values);
  return vec && vec.z < -0.05 ? vec : null;
};
