// The Goldberg machine as a World file, in its own frame (see machine-design.ts).
// Each ramp board, rail, post, wall,
// ball, domino and the gate is an element of a `box`, `ball`, `post` or `gate`
// component, placed and turned (schema version 3), with a `body` child for what
// is physical. The `target` element says where the last ball must arrive.
import {
  componentStatus,
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToJson,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldEntity } from "@canvas-ir/world-document";
import { bodiesOf, bodyV12 } from "@canvas-ir/world-example/body";
import type { Body } from "@canvas-ir/world-example/body";
import type { MachineDesign, MachinePart, PartKind } from "./machine-design";

const number = { type: "number" } as const;

const point = {
  type: "object",
  properties: { x: number, y: number, z: number },
  required: ["x", "y", "z"],
  additionalProperties: false,
} as const;

const color = { type: "string", minLength: 1 } as const;

const SCHEMAS = {
  box: { extent: point, color },
  gate: { extent: point, color },
  ball: { radius: number, color },
  post: { height: number, diameter: number, color },
  target: { ball: color },
} as const;

type Kind = keyof typeof SCHEMAS;

const KINDS = Object.keys(SCHEMAS) as Kind[];

function declare(kind: Kind): ComponentDeclaration {
  const properties = SCHEMAS[kind];
  return {
    name: `canvas-ir.machine.${kind}`,
    declaration: "1.0.0",
    implementation: "1.0.0",
    properties: {
      type: "object",
      properties,
      required: Object.keys(properties),
      additionalProperties: false,
    },
  };
}

function pin(id: string, { name, declaration, implementation }: ComponentDeclaration) {
  return { tag: "component", id, props: { name, declaration, implementation }, content: [] };
}

function partNode({ id, kind, position, rotation, body, ...shape }: MachinePart) {
  const bodies = body
    ? [
        {
          tag: "entity",
          id: `${id}/body`,
          props: {
            kind: "body",
            component: "pin:body",
            position: { x: 0, y: 0, z: 0 },
            parameters: body,
          },
          content: [],
        },
      ]
    : [];
  const props = {
    kind,
    component: `pin:${kind}`,
    position,
    ...(rotation && { rotation }),
    parameters: shape,
  };
  return { tag: "entity", id, props, content: bodies };
}

/** A machine as a World file. */
export function machineSource({ parts, ball: arriving }: MachineDesign): string {
  const target = {
    tag: "entity",
    id: "target",
    props: {
      kind: "target",
      component: "pin:target",
      position: { x: 0, y: 0, z: 0 },
      parameters: { ball: arriving },
    },
    content: [],
  };
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: "goldberg-machine",
      props: {
        version: worldSchema.version,
        space: "3d",
        profile: "canvas-ir.machine@1",
        units: "m",
        y: "up",
      },
      content: [
        pin("pin:body", bodyV12),
        ...KINDS.map((kind) => pin(`pin:${kind}`, declare(kind))),
        ...parts.map(partNode),
        target,
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function readPart(entity: WorldEntity, body: Body | undefined): MachinePart {
  const { x, y, z = 0 } = entity.position;
  const rotation = entity.rotation && "w" in entity.rotation ? entity.rotation : undefined;
  return {
    id: entity.id,
    kind: entity.kind as PartKind,
    position: { x, y, z },
    ...(rotation && { rotation }),
    ...(entity.parameters as unknown as Omit<MachinePart, "id" | "kind" | "position">),
    ...(body && { body }),
  };
}

function openMachine(source: string) {
  const table = openWorldSource(source);
  const world = table.ok ? projectWorld(table.value) : table;
  if (!table.ok || !world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  // Bodies are made in the order the file lists them, so a run repeats.
  const order = (worldToJson(table.value).root.content ?? []).map(
    (node) => (node as { id?: string }).id,
  );
  return { world: world.value, order };
}

function isMachineElement(entity: WorldEntity): boolean {
  return entity.parentId === undefined && KINDS.some((kind) => kind === entity.kind);
}

/** Read a machine from a World file. A part the machine cannot read is refused. */
export function readMachine(source: string): MachineDesign {
  const { world, order } = openMachine(source);
  const statuses = componentStatus(world, KINDS.map(declare));
  const bodies = bodiesOf(world);
  const mine = [...world.entities.values()]
    .filter(isMachineElement)
    .sort((first, second) => order.indexOf(first.id) - order.indexOf(second.id));
  const unread = mine.find(({ id }) => statuses.get(id)?.state !== "supported");
  if (unread) {
    throw new Error(`The machine cannot read ${unread.id}`);
  }
  const target = mine.find(({ kind }) => kind === "target");
  const parts = mine.filter((entity) => entity !== target);
  return {
    parts: parts.map((entity) => readPart(entity, bodies.get(entity.id))),
    ball: (target?.parameters as { ball?: string } | undefined)?.ball ?? "",
  };
}
