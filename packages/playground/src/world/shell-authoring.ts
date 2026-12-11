import { defineDocumentSchema, joinClient, SequenceAllocator } from "ml-collab-codec";
import type { ChangeBuilder, RequestEnvelope, ServerEvent } from "ml-collab-codec";
import {
  moveCamera,
  moveEntity,
  projectWorld,
  worldSchemaDefinition,
} from "@canvas-ir/world-document";
import type { WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";

export const shellWorldDefinition = { ...worldSchemaDefinition, id: "runtime-canvas-ir-world" };

const schema = defineDocumentSchema(shellWorldDefinition);

export interface WorldConnection {
  readonly bootstrap: { document: unknown; actor: string; replica: string; writable: boolean };
  submit(request: RequestEnvelope): Promise<unknown>;
}

interface WorldCommand {
  readonly kind: "entity" | "camera";
  readonly id: string;
  readonly position: WorldPosition;
}

export class ShellWorldAuthoring {
  private readonly replica: ReturnType<typeof joinClient>;

  constructor(private readonly connection: WorldConnection) {
    const { bootstrap } = connection;
    this.replica = joinClient({
      bootstrap: bootstrap.document,
      actor: bootstrap.actor,
      schema,
      allocator: SequenceAllocator.ephemeral(bootstrap.replica),
    });
  }

  get writable(): boolean {
    return this.connection.bootstrap.writable;
  }

  get world(): WorldSnapshot {
    const projected = projectWorld(this.replica.getSnapshot().table);
    if (!projected.ok) {
      throw new Error("World has invalid authored references");
    }
    return projected.value;
  }

  receive(events: ServerEvent[]): void {
    this.replica.receive(events);
  }

  async save(command: WorldCommand): Promise<void> {
    await this.edit((builder) => {
      applyCommand(builder, command);
    });
  }

  /** Makes an edit and saves it through Shell; it must leave a valid World. */
  async edit(write: (builder: ChangeBuilder) => void): Promise<void> {
    if (!this.writable) {
      throw new Error("This World is read-only");
    }
    this.replica.transact((builder) => {
      write(builder);
      if (!projectWorld(builder.current()).ok) {
        throw new Error("The edit would produce an invalid World");
      }
    });
    const request = this.replica.nextRequest();
    if (!request) {
      return;
    }
    const events = (await this.connection.submit(request)) as ServerEvent[];
    this.receive(events);
    if (!events.some((event) => event.type === "receipt" && event.outcome === "applied")) {
      throw new Error("Shell declined the World edit");
    }
  }
}

function applyCommand(builder: ChangeBuilder, command: WorldCommand): void {
  if (command.kind === "entity") {
    moveEntity(builder, command.id, command.position);
  } else {
    moveCamera(builder, command.id, command.position);
  }
}
