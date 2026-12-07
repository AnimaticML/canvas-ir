import { defineDocumentSchema, joinClient, SequenceAllocator } from "ml-collab-codec";
import type { ServerEvent } from "ml-collab-codec";
import { moveEntity, projectWorld } from "../src";
import type { WorldSnapshot } from "../src";
import { worldSchemaDefinition } from "../src/schema";

type Connection = {
  bootstrap: { document: unknown; actor: string; replica: string; writable: boolean };
  submit: (request: unknown) => Promise<unknown>;
  dispose: () => void;
};

type Connect = (options: {
  parentOrigin: string;
  onEvents: (events: unknown) => void;
}) => Promise<Connection>;

function element(id: string): HTMLElement {
  const found = document.getElementById(id);
  if (!found) {
    throw new Error(`Missing view element "${id}".`);
  }
  return found;
}

function scene(snapshot: WorldSnapshot) {
  const canvas = element("scene");
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new Error("Expected a World canvas.");
  }
  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }
  context.clearRect(0, 0, canvas.width, canvas.height);
  for (const entity of snapshot.entities.values()) {
    const { x, y } = entity.worldPosition;
    const left = canvas.width / 2 + 65 * x;
    const top = canvas.height * 0.78 - 65 * y;
    context.fillStyle = entity.kind === "table" ? "#836043" : "#12675d";
    context.fillRect(left - 17, top - 14, 34, 28);
    context.fillStyle = "#17232f";
    context.font = "15px system-ui";
    context.fillText(entity.id, left - 14, top + 33);
  }
}

function draw(snapshot: WorldSnapshot) {
  const table = snapshot.entities.get("table");
  if (!table) {
    throw new Error("The interview has no table.");
  }
  element("position").textContent = String(table.position.x);
  element("resources").textContent = [...snapshot.resources.keys()].join(", ");
  scene(snapshot);
}

export async function startWorld(connect: Connect, format: string, parentOrigin: string) {
  const pending: ServerEvent[] = [];
  let deliver = (events: ServerEvent[]) => {
    pending.push(...events);
  };
  const receive = (value: unknown) => {
    if (Array.isArray(value)) {
      deliver(value as ServerEvent[]);
    }
  };
  const connection = await connect({ parentOrigin, onEvents: receive });
  const { actor, replica, writable, document: bootstrap } = connection.bootstrap;
  const schema = defineDocumentSchema({ ...worldSchemaDefinition, id: format });
  const client = joinClient({
    actor,
    bootstrap,
    schema,
    allocator: SequenceAllocator.ephemeral(replica),
  });
  deliver = (events) => {
    client.receive(events);
    draw(readScene(client));
  };
  deliver(pending);
  if (writable) {
    bindEditor(connection, client, receive);
  }
  window.addEventListener(
    "pagehide",
    () => {
      connection.dispose();
    },
    { once: true },
  );
}

function readScene(client: ReturnType<typeof joinClient>) {
  const projected = projectWorld(client.getSnapshot().table);
  if (!projected.ok) {
    throw new Error(projected.diagnostics.map(({ message }) => message).join(" "));
  }
  return projected.value;
}

function bindEditor(
  connection: Connection,
  client: ReturnType<typeof joinClient>,
  receive: (events: unknown) => void,
) {
  const controls = element("editor");
  const input = element("offset");
  const button = element("apply");
  const status = element("status");
  if (!(input instanceof HTMLInputElement) || !(button instanceof HTMLButtonElement)) {
    throw new Error("Expected World position controls.");
  }
  controls.hidden = false;
  button.addEventListener("click", () => {
    const position = input.valueAsNumber;
    if (button.disabled || !Number.isFinite(position)) {
      return;
    }
    button.disabled = true;
    status.textContent = "Saving…";
    void submitPosition({ connection, client, receive }, position)
      .then(() => {
        status.textContent = "Saved";
      })
      .catch(() => {
        status.textContent = "The edit was not saved. Reopen the scene to retry.";
      })
      .finally(() => {
        button.disabled = false;
      });
  });
}

type Submission = {
  connection: Connection;
  client: ReturnType<typeof joinClient>;
  receive: (events: unknown) => void;
};

async function submitPosition({ connection, client, receive }: Submission, offset: number) {
  const table = readScene(client).entities.get("table");
  if (!table || table.position.x === offset) {
    throw new Error("No new table position.");
  }
  client.transact((builder) => {
    moveEntity(builder, table.id, { ...table.position, x: offset });
  });
  const request = client.nextRequest();
  if (!request) {
    throw new Error("No World change to submit.");
  }
  const events = await connection.submit(request);
  receive(events);
  if (!hasAppliedReceipt(events, request.seq, request.replica)) {
    throw new Error("Shell did not acknowledge the World edit.");
  }
  if (readScene(client).entities.get(table.id)?.position.x !== offset) {
    throw new Error("Shell did not accept the World position.");
  }
}

function hasAppliedReceipt(value: unknown, sequence: number, replica: string) {
  return (
    Array.isArray(value) &&
    (value as ServerEvent[]).some(
      (event) =>
        event.type === "receipt" &&
        event.outcome === "applied" &&
        event.request.seq === sequence &&
        event.request.replica === replica,
    )
  );
}
