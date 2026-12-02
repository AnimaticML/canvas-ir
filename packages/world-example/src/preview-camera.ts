import type { WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
import { OrthographicCamera, PerspectiveCamera, Vector3 } from "three";
import type { Box3 } from "three";

export const worldViewport = { width: 400, height: 300 };

const aspect = worldViewport.width / worldViewport.height;

export function worldVector({ x, y, z = 0 }: WorldPosition): Vector3 {
  return new Vector3(x, y, z);
}

function perspective(eye: Vector3, target: Vector3, span: number): PerspectiveCamera {
  if (eye.equals(target)) {
    eye.z += Math.max(2, span);
  }
  const far = Math.max(100, eye.distanceTo(target) + span * 4);
  const camera = new PerspectiveCamera(55, aspect, 0.1, far);
  camera.position.copy(eye);
  camera.lookAt(target);
  return camera;
}

function orthographic(target: Vector3, span: number): OrthographicCamera {
  const half = span / 2;
  const camera = new OrthographicCamera(-half * aspect, half * aspect, half, -half, 0.1, 100);
  camera.position.copy(target).add(new Vector3(0, 0, 10));
  camera.lookAt(target);
  return camera;
}

function authoredPose(world: WorldSnapshot, cameraId: string) {
  const pose = world.cameras.get(cameraId);
  const subject = pose && world.entities.get(pose.targetId);
  if (!pose || !subject) {
    throw new Error(`Missing camera or target for "${cameraId}"`);
  }
  return { eye: worldVector(pose.worldPosition), target: worldVector(subject.worldPosition) };
}

function overviewPose(bounds: Box3, span: number) {
  const target = bounds.getCenter(new Vector3());
  const eye = target.clone().addScaledVector(new Vector3(0.55, 0.65, 1.35), span);
  return { eye, target };
}

export function previewCamera(world: WorldSnapshot, bounds: Box3, cameraId?: string) {
  const span = Math.max(2, bounds.getSize(new Vector3()).length());
  const { eye, target } =
    cameraId === undefined ? overviewPose(bounds, span) : authoredPose(world, cameraId);
  const camera =
    world.space === "3d"
      ? perspective(eye, target, span)
      : orthographic(target, cameraId === undefined ? span * 1.4 : 5);
  camera.name = cameraId ?? "";
  camera.updateMatrixWorld(true);
  return camera;
}
