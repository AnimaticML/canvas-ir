import { worldSchema, worldToJson } from "@canvas-ir/world-document";
import type { DocumentSource, OpenedDocument } from "@canvas-ir/world-document";
import type { WorldRoom } from "./world-room";

/**
 * The host's shelf of World rooms, opened under one viewer's grants. It
 * serves a pinned revision from the room's retained history and reports a
 * revision it no longer keeps.
 */
export class WorldLibrary {
  private readonly rooms = new Map<string, WorldRoom>();

  private readonly readers = new Map<string, Set<string>>();

  add(room: WorldRoom, readers: readonly string[]): void {
    const { documentId } = room.authority.scope();
    this.rooms.set(documentId, room);
    this.readers.set(documentId, new Set(readers));
  }

  /** The library as one viewer sees it. */
  sourceFor(viewer: string): DocumentSource {
    return {
      open: (target, revision) => {
        const room = this.rooms.get(target);
        if (!room) {
          return "missing";
        }
        if (!this.readers.get(target)?.has(viewer)) {
          return "forbidden";
        }
        return this.opened(room, revision);
      },
    };
  }

  private opened(room: WorldRoom, revision?: number): OpenedDocument | "unavailable" {
    const at = revision ?? room.revision;
    if (at > room.revision || room.authority.transitionsSince(at) === undefined) {
      return "unavailable";
    }
    return {
      format: worldSchema.id,
      formatVersion: worldSchema.version,
      revision: at,
      content: worldToJson(room.tableAt(at)),
    };
  }
}
