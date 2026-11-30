import type { ObjectSource } from "@canvas-ir/observation";
import type { WorldSnapshot } from "@canvas-ir/world-document";

export function sources(world: WorldSnapshot): Map<string, ObjectSource> {
  const result = new Map<string, ObjectSource>();
  for (const objectId of world.entities.keys()) {
    result.set(objectId, { kind: "authored", documentId: world.id, objectId });
  }
  return result;
}
