// The physics sandbox's scene as a World file: each crate, ball and star is an
// element of its own component, holding a `body` child with its mass, friction,
// bounciness and collider. The stage (walls, ramps, pegs) belongs to the
// sandbox itself and is not saved.
import {
  componentStatus,
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldEntity, WorldSnapshot } from "@canvas-ir/world-document";
import { BODY, bodiesOf, bodyV11 } from "@canvas-ir/world-example/body";
import type { Body, Collider } from "@canvas-ir/world-example/body";

export type PieceKind = "crate" | "ball" | "star";

const KINDS: readonly PieceKind[] = ["crate", "ball", "star"];

/** One thing in the sandbox: where its center is, how far it has turned, how it looks and its body. */
export interface SandboxPiece {
  readonly id: string;
  readonly kind: PieceKind;
  readonly x: number;
  readonly y: number;
  readonly angle: number;
  readonly size: number;
  readonly color: string;
  readonly body: Body;
}

const SANDBOX_PROFILE = "canvas-ir.sandbox@1";

/** Pixels per meter, as the physics package simulates by default. */
const SCALE = 50;

const COLLIDERS: Readonly<Record<PieceKind, Collider["shape"]>> = {
  crate: "box",
  ball: "sphere",
  star: "hull",
};

/** A piece's area in square meters: a crate's square, a ball's disc, a star's hull of five points. */
function areaOf(kind: PieceKind, size: number): number {
  const side = size / SCALE;
  if (kind === "ball") {
    return Math.PI * (side / 2) ** 2;
  }
  return kind === "star" ? 2.5 * Math.sin((2 * Math.PI) / 5) * (side / 2) ** 2 : side ** 2;
}

function colliderOf(kind: PieceKind, size: number): Collider {
  const shape = COLLIDERS[kind];
  if (shape === "sphere") {
    return { shape, radius: size / 2 };
  }
  return shape === "box" ? { shape, size } : { shape };
}

/** The body of a piece the sandbox drops, from the density and bounciness it simulates with. */
export function pieceBody(
  { kind, size }: Pick<SandboxPiece, "kind" | "size">,
  { density, restitution }: { density: number; restitution: number },
): Body {
  const mass = density * areaOf(kind, size);
  return { mass, friction: 0.4, restitution, collider: colliderOf(kind, size) };
}

/** The density the 2D simulation takes, from the body's authored mass. */
export function densityOf({ kind, size, body }: SandboxPiece): number {
  return body.mass / areaOf(kind, size);
}

function declare(kind: PieceKind): ComponentDeclaration {
  return {
    name: `canvas-ir.sandbox.${kind}`,
    declaration: "1.0.0",
    implementation: "1.0.0",
    properties: {
      type: "object",
      properties: {
        size: { type: "number", exclusiveMinimum: 0 },
        color: { type: "string", minLength: 1 },
      },
      required: ["size", "color"],
      additionalProperties: false,
    },
  };
}

const PIECES = KINDS.map(declare);

function pin(id: string, { name, declaration, implementation }: ComponentDeclaration) {
  return { tag: "component", id, props: { name, declaration, implementation }, content: [] };
}

function pieceNode({ id, kind, x, y, angle, size, color, body }: SandboxPiece) {
  const bodyNode = {
    tag: "entity",
    id: `${id}/body`,
    props: { kind: "body", component: "pin:body", position: { x: 0, y: 0 }, parameters: body },
    content: [],
  };
  const parameters = { size, color };
  const position = { x, y };
  const props = { kind, component: `pin:${kind}`, position, rotation: { angle }, parameters };
  return { tag: "entity", id, props, content: [bodyNode] };
}

/** The sandbox's pieces as a World file. */
export function sandboxSource(pieces: readonly SandboxPiece[]): string {
  const kinds = KINDS.filter((kind) => pieces.some((piece) => piece.kind === kind));
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: "physics-sandbox",
      props: {
        version: worldSchema.version,
        space: "2d",
        profile: SANDBOX_PROFILE,
        units: "px",
        y: "down",
      },
      content: [
        pin("pin:body", bodyV11),
        ...kinds.map((kind) => pin(`pin:${kind}`, declare(kind))),
        ...pieces.map(pieceNode),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function openSandbox(source: string): WorldSnapshot {
  const table = openWorldSource(source);
  const world = table.ok ? projectWorld(table.value) : table;
  if (!world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  if (world.value.space !== "2d") {
    throw new Error("A sandbox scene is a 2D World");
  }
  return world.value;
}

function isPiece(entity: WorldEntity): entity is WorldEntity & { kind: PieceKind } {
  return entity.parentId === undefined && KINDS.some((kind) => kind === entity.kind);
}

function readPiece(entity: WorldEntity & { kind: PieceKind }, body: Body | undefined) {
  if (!body) {
    throw new Error(`${entity.id} has no ${BODY} body`);
  }
  const angle = entity.rotation && "angle" in entity.rotation ? entity.rotation.angle : 0;
  const { size, color } = entity.parameters as {
    size: number;
    color: string;
  };
  const { x, y } = entity.position;
  return { id: entity.id, kind: entity.kind, x, y, angle, size, color, body };
}

/**
 * The pieces of a sandbox scene. A piece whose component or body the sandbox
 * cannot read is refused; other elements are not sandbox pieces and are skipped.
 */
export function readSandbox(source: string): SandboxPiece[] {
  const world = openSandbox(source);
  const statuses = componentStatus(world, PIECES);
  const bodies = bodiesOf(world);
  return [...world.entities.values()].filter(isPiece).map((entity) => {
    const status = statuses.get(entity.id);
    if (status?.state !== "supported") {
      throw new Error(`The sandbox cannot read ${entity.id}`);
    }
    return readPiece(entity, bodies.get(entity.id));
  });
}
