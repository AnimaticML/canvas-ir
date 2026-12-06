// A calibrated pair of cameras as seen from the other one, so two devices can use one calibration: where A has B at
// x_B = R x_A + t, B has A at x_A = Rᵀ x_B − Rᵀ t, and the two focal lengths change places.
import { apply, transpose } from "./linalg";
import type { CameraRig } from "./two-view-match";
import { scale } from "./vec";

export const reversedRig = (rig: CameraRig): CameraRig => {
  const rotation = transpose(rig.pair.rotation);
  return {
    ...rig,
    pair: { rotation, translation: scale(apply(rotation, rig.pair.translation), -1) },
    focal: { a: rig.focal.b, b: rig.focal.a },
  };
};
