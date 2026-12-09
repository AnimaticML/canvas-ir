// The 3D page's room as a World file (canvas-ir.room@1): its lights and the
// panel's stand as `light` and `mesh` elements, with `body` children for what
// crates bounce off, and each window lifted off the table as a tablet: a
// `surface` element that references the board document and names the window
// it shows. The board itself stays its own document; the room only refers to it.
import {
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldSnapshot } from "@canvas-ir/world-document";
import { bodiesOf, bodyV12 } from "@canvas-ir/world-example/body";
import type { Body } from "@canvas-ir/world-example/body";
import { lightV1, meshV1, roomOf, surfaceV1 } from "@canvas-ir/world-example/room";
import type { Room, Vec3 } from "@canvas-ir/world-example/room";

const ROOM_PROFILE = "canvas-ir.room@1";

/** The board document the room's table and tablets show. */
export const BOARD_DOCUMENT = {
  id: "board",
  format: "canvas-ir.world",
  target: "playground-board",
};

/** A window lifted off the table: where it stands, how it is turned about the vertical, and its size in meters. */
export interface TabletRecord {
  readonly window: string;
  readonly at: Vec3;
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
}

function pin(id: string, { name, declaration, implementation }: ComponentDeclaration) {
  return { tag: "component", id, props: { name, declaration, implementation }, content: [] };
}

interface Node {
  readonly tag: string;
  readonly id: string;
  readonly props: Readonly<Record<string, unknown>>;
  readonly content: readonly Node[];
}

function element(id: string, component: string, props: Readonly<Record<string, unknown>>): Node {
  return {
    tag: "entity",
    id,
    props: { kind: component, component: `pin:${component}`, ...props },
    content: [],
  };
}

function withBody(node: Node, body: Body): Node {
  const child = element(`${node.id}/body`, "body", {
    position: { x: 0, y: 0, z: 0 },
    parameters: body,
  });
  return { ...node, content: [child] };
}

const SLATE = "#64748b";

function lights(): Node[] {
  return [
    element("sky", "light", {
      position: { x: 0, y: 0, z: 0 },
      parameters: {
        type: "ambient",
        color: "#ffffff",
        intensity: 0.65,
        ground: "#8c99ad",
        direction: { x: 0, y: 1, z: 0 },
      },
    }),
    element("sun", "light", {
      position: { x: 6, y: 14, z: -8 },
      parameters: {
        type: "directional",
        color: "#ffffff",
        intensity: 0.75,
        direction: { x: -0.4, y: -1, z: 0.5 },
        shadows: true,
      },
    }),
  ];
}

function stand(): Node[] {
  const back = { x: 2.88, y: 1.8, z: 0.04 };
  return [
    withBody(
      element("stand/pole", "mesh", {
        position: { x: 0, y: 0.5, z: 3 },
        parameters: { shape: "cylinder", radius: 0.04, height: 1, color: SLATE },
      }),
      {
        mass: 0,
        friction: 0.5,
        restitution: 0,
        collider: { shape: "capsule", radius: 0.04, height: 1 },
      },
    ),
    withBody(
      element("stand/back", "mesh", {
        position: { x: 0, y: 1.9, z: 3.03 },
        parameters: { shape: "box", extent: back, color: SLATE },
      }),
      { mass: 0, friction: 0.5, restitution: 0.4, collider: { shape: "box", extent: back } },
    ),
  ];
}

function tablet({ window, at, yaw, width, height }: TabletRecord): Node {
  return element(`tablet:${window}`, "surface", {
    document: BOARD_DOCUMENT.id,
    position: at,
    rotation: { x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) },
    parameters: { width, height, window },
  });
}

/** The room as a World file, with the windows lifted as tablets. */
export function roomSource(tablets: readonly TabletRecord[] = []): string {
  const { id, format, target } = BOARD_DOCUMENT;
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: "playground-room",
      props: {
        version: worldSchema.version,
        space: "3d",
        profile: ROOM_PROFILE,
        units: "m",
        y: "up",
      },
      content: [
        ...[bodyV12, meshV1, lightV1, surfaceV1].map((declaration) =>
          pin(`pin:${declaration.name.replace("canvas-ir.", "")}`, declaration),
        ),
        { tag: "document", id, props: { format, target }, content: [] },
        ...lights(),
        ...stand(),
        ...tablets.map(tablet),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function open(source: string): WorldSnapshot {
  const table = openWorldSource(source);
  const world = table.ok ? projectWorld(table.value) : table;
  if (!world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  if (world.value.profile !== ROOM_PROFILE) {
    throw new Error(`Expected a ${ROOM_PROFILE} room`);
  }
  return world.value;
}

function yawOf(rotation: unknown): number {
  const turn = rotation as { y?: number; w?: number } | undefined;
  return 2 * Math.atan2(turn?.y ?? 0, turn?.w ?? 1);
}

/** What a room file holds: its meshes, lights and surfaces, the bodies of its meshes, and its tablets. */
export interface RoomScene {
  readonly room: Room;
  readonly bodies: ReadonlyMap<string, Body>;
  readonly tablets: readonly TabletRecord[];
}

/** Reads a room from a World file. Surfaces that show another document than the board are refused. */
export function readRoom(source: string): RoomScene {
  const world = open(source);
  const room = roomOf(world);
  const tablets = room.surfaces.map(({ entity, value }) => {
    const target = world.documents.get(entity.documentId ?? "")?.target;
    if (target !== BOARD_DOCUMENT.target || !value.window) {
      throw new Error(`Tablet ${entity.id} must show a window of the board`);
    }
    const { x, y, z = 0 } = entity.position;
    return {
      window: value.window,
      at: { x, y, z },
      yaw: yawOf(entity.rotation),
      width: value.width,
      height: value.height,
    };
  });
  return { room, bodies: bodiesOf(world), tablets };
}
