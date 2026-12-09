// Pelican Ride's course as a World file: the terrain's features, the lakes,
// fish, crates (each with a body), signs, checkpoints and the finish, each an
// element of its own pinned component. The game reads its course from this
// data, so a course can be saved, shared and edited like any other World.
import {
  componentStatus,
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldEntity, WorldSnapshot } from "@canvas-ir/world-document";
import { bodiesOf, bodyV1 } from "@canvas-ir/world-example/body";
import type { Body } from "@canvas-ir/world-example/body";

/** A smooth hill (`height` up) or dip (negative) of half-width `width`, or a smooth rise from `from` to `to` that ends there. */
export type Feature =
  | { readonly shape: "bump"; readonly at: number; readonly width: number; readonly height: number }
  | { readonly shape: "ramp"; readonly from: number; readonly to: number; readonly height: number };

export interface Crate {
  readonly x: number;
  readonly y: number;
  readonly size: number;
  readonly body: Body;
}

export interface Course {
  /** The ground's height where nothing raises it; y grows down. */
  readonly base: number;
  /** Where the course ends; the finish is 300 before it. */
  readonly end: number;
  readonly features: readonly Feature[];
  /** No ground between a lake's ends, water below. */
  readonly lakes: readonly { readonly from: number; readonly to: number }[];
  readonly fish: readonly { readonly x: number; readonly y: number }[];
  /** Where a fall puts the bike back. */
  readonly checkpoints: readonly number[];
  readonly crates: readonly Crate[];
  readonly signs: readonly { readonly x: number; readonly text: string }[];
}

const smooth = (t: number): number => t * t * (3 - 2 * t);

function lift(feature: Feature, x: number): number {
  if (feature.shape === "bump") {
    const distance = Math.abs(x - feature.at) / feature.width;
    return distance >= 1 ? 0 : feature.height * smooth(1 - distance);
  }
  const { from, to, height } = feature;
  return x <= from || x > to ? 0 : height * smooth((x - from) / (to - from));
}

/** The ground's height at x (smaller is higher). */
export function groundY(course: Course, x: number): number {
  return course.features.reduce((y, feature) => y - lift(feature, x), course.base);
}

export function inLake(course: Course, x: number): boolean {
  return course.lakes.some((lake) => x > lake.from && x < lake.to);
}

/** Pixels per meter in the game's physics. */
const SCALE = 50;

/** A crate's body, from the density the game simulates it with. */
export function crateBody(size: number, density: number): Body {
  const mass = density * (size / SCALE) ** 2;
  return { mass, friction: 0.7, restitution: 0.1, collider: { shape: "box", size } };
}

export function crateDensity({ size, body }: Crate): number {
  return body.mass / (size / SCALE) ** 2;
}

const KINDS = ["terrain", "lake", "fish", "checkpoint", "crate", "sign", "finish"] as const;

type Kind = (typeof KINDS)[number];

const number = { type: "number" } as const;

const text = { type: "string", minLength: 1 } as const;

type JsonSchema = NonNullable<ComponentDeclaration["properties"]>;

function object(
  properties: Readonly<Record<string, JsonSchema>>,
  required: readonly string[] = [],
): JsonSchema {
  return { type: "object", properties, required: [...required], additionalProperties: false };
}

const feature = object(
  {
    shape: { enum: ["bump", "ramp"] },
    at: number,
    width: number,
    from: number,
    to: number,
    height: number,
  },
  ["shape", "height"],
);

const SCHEMAS: Readonly<Record<Kind, JsonSchema>> = {
  terrain: object({ base: number, end: number, features: { type: "array", items: feature } }, [
    "base",
    "end",
    "features",
  ]),
  lake: object({ from: number, to: number }, ["from", "to"]),
  fish: object({}),
  checkpoint: object({}),
  crate: object({ size: { type: "number", exclusiveMinimum: 0 } }, ["size"]),
  sign: object({ text }, ["text"]),
  finish: object({}),
};

function declare(kind: Kind): ComponentDeclaration {
  return {
    name: `canvas-ir.course.${kind}`,
    declaration: "1.0.0",
    implementation: "1.0.0",
    properties: SCHEMAS[kind],
  };
}

const DECLARATIONS = KINDS.map(declare);

interface Node {
  readonly tag: string;
  readonly id: string;
  readonly props: object;
  readonly content: readonly Node[];
}

interface Placed {
  readonly id: string;
  readonly at: { x: number; y: number };
  readonly parameters?: object;
}

function element(kind: Kind, { id, at, parameters }: Placed): Node {
  const props = { kind, component: `pin:${kind}`, position: at, ...(parameters && { parameters }) };
  return { tag: "entity", id, props, content: [] };
}

/** The ID of the `index`th element of a kind: `crate 0`, `crate 1` and so on. */
function nth(kind: Kind, index: number): string {
  return `${kind} ${String(index)}`;
}

function pin(id: string, { name, declaration, implementation }: ComponentDeclaration): Node {
  return { tag: "component", id, props: { name, declaration, implementation }, content: [] };
}

function crateNode({ x, y, size, body }: Crate, index: number): Node {
  const id = nth("crate", index);
  const crate = element("crate", { id, at: { x, y }, parameters: { size } });
  const held = { kind: "body", component: "pin:body", position: { x: 0, y: 0 }, parameters: body };
  return { ...crate, content: [{ tag: "entity", id: `${id}/body`, props: held, content: [] }] };
}

function elements(course: Course): Node[] {
  const { base, end, features } = course;
  const ground = (x: number) => ({ x, y: groundY(course, x) });
  const origin = { x: 0, y: 0 };
  return [
    element("terrain", { id: "terrain", at: origin, parameters: { base, end, features } }),
    ...course.lakes.map((lake, i) =>
      element("lake", { id: nth("lake", i), at: origin, parameters: lake }),
    ),
    ...course.fish.map((at, i) => element("fish", { id: nth("fish", i), at })),
    ...course.checkpoints.map((x, i) =>
      element("checkpoint", { id: nth("checkpoint", i), at: ground(x) }),
    ),
    ...course.crates.map(crateNode),
    ...course.signs.map(({ x, text }, i) =>
      element("sign", { id: nth("sign", i), at: ground(x), parameters: { text } }),
    ),
    element("finish", { id: "finish", at: ground(end - 300) }),
  ];
}

/** A course as a World file. */
export function courseSource(course: Course): string {
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: "pelican-course",
      props: {
        version: worldSchema.version,
        space: "2d",
        profile: "canvas-ir.course@1",
        units: "px",
        y: "down",
      },
      content: [
        pin("pin:body", bodyV1),
        ...KINDS.map((kind) => pin(`pin:${kind}`, declare(kind))),
        ...elements(course),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function openCourse(source: string): WorldSnapshot {
  const table = openWorldSource(source);
  const world = table.ok ? projectWorld(table.value) : table;
  if (!world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  return world.value;
}

/** The course's elements of each kind, in the order they were saved. Throws on one the game cannot read. */
function byKind(world: WorldSnapshot) {
  const statuses = componentStatus(world, DECLARATIONS);
  const found = new Map<Kind, WorldEntity[]>(KINDS.map((kind) => [kind, []]));
  for (const entity of world.entities.values()) {
    const list = found.get(entity.kind as Kind);
    if (!list || entity.parentId !== undefined) {
      continue;
    }
    if (statuses.get(entity.id)?.state !== "supported") {
      throw new Error(`The course cannot read ${entity.id}`);
    }
    list.push(entity);
  }
  const ordered = (kind: Kind) =>
    (found.get(kind) ?? []).sort((first, second) => indexOf(first.id) - indexOf(second.id));
  return ordered;
}

function indexOf(id: string): number {
  return Number(/ (\d+)$/.exec(id)?.[1] ?? 0);
}

type Terrain = Pick<Course, "base" | "end" | "features">;

function terrainOf(entity: WorldEntity | undefined): Terrain {
  if (!entity) {
    throw new Error("A course needs a terrain");
  }
  return entity.parameters as unknown as Terrain;
}

function lakeOf({ parameters: held }: WorldEntity) {
  return held as unknown as Course["lakes"][number];
}

/** Read a course from a World file. */
export function readCourse(source: string): Course {
  const world = openCourse(source);
  const elementsOf = byKind(world);
  const bodies = bodiesOf(world);
  return {
    ...terrainOf(elementsOf("terrain")[0]),
    lakes: elementsOf("lake").map(lakeOf),
    fish: elementsOf("fish").map(({ position: { x, y } }) => ({ x, y })),
    checkpoints: elementsOf("checkpoint").map(({ position }) => position.x),
    crates: elementsOf("crate").map(({ id, position: { x, y }, parameters: held }) => {
      const body = bodies.get(id);
      if (!body) {
        throw new Error(`${id} has no body`);
      }
      return { x, y, size: (held as { size: number }).size, body };
    }),
    signs: elementsOf("sign").map(({ position, parameters: held }) => ({
      x: position.x,
      text: (held as { text: string }).text,
    })),
  };
}
