import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import "@babylonjs/core/Physics/joinedPhysicsEngineComponent";
import { HavokPlugin } from "@babylonjs/core/Physics/v2/Plugins/havokPlugin";
import type { Scene } from "@babylonjs/core/scene";
import type HavokPhysics from "@babylonjs/havok";

export type Havok = Awaited<ReturnType<typeof HavokPhysics>>;

export function fixedHavok(scene: Scene, wasm: Havok): HavokPlugin {
  scene.useRightHandedSystem = true;
  const plugin = new HavokPlugin(true, wasm);
  scene.enablePhysics(Vector3.Zero(), plugin);
  return plugin;
}
