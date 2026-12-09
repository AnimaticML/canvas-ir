import { defineDocumentSchema } from "ml-collab-codec";
import type { DocumentSchemaDefinition, JsonSchema } from "ml-collab-codec";

const id = { type: "string", minLength: 1 } as const;

const coordinate = { type: "number" } as const;

const position = {
  type: "object",
  properties: { x: coordinate, y: coordinate, z: coordinate },
  required: ["x", "y"],
  additionalProperties: false,
} as const;

const placement = { position, relativeTo: id };

const sceneChildren = ["entity", "camera"] as const;

const json = { type: "object", additionalProperties: true } as const;

const semver = { type: "string", pattern: "^\\d+\\.\\d+\\.\\d+$" } as const;

const leaf = (properties: Readonly<Record<string, JsonSchema>>, required: readonly string[] = []) =>
  ({
    identity: "stable",
    content: { mode: "none" },
    props: { type: "object", properties, required, additionalProperties: false },
  }) as const;

const common = {
  resource: leaf({ uri: id }, ["uri"]),
  camera: leaf({ ...placement, target: id }, ["position", "target"]),
  view: leaf({ camera: id }),
};

/** The first slice: kept so version 1 files still open. They are upgraded on read. */
export const worldSchemaV1 = defineDocumentSchema({
  id: "canvas-ir.world",
  version: "1",
  rootTag: "world",
  components: {
    world: {
      identity: "stable",
      content: { mode: "element", allowedTags: [...sceneChildren, "resource", "view"] },
      props: {
        type: "object",
        properties: {
          version: { type: "string", const: "1" },
          space: { type: "string", enum: ["2d", "3d"] },
          defaultCamera: id,
        },
        required: ["version", "space"],
        additionalProperties: false,
      },
    },
    entity: {
      identity: "stable",
      content: { mode: "element", allowedTags: sceneChildren },
      props: {
        type: "object",
        properties: { ...placement, kind: id, resource: id, parameters: json },
        required: ["position", "kind"],
        additionalProperties: false,
      },
    },
    ...common,
  },
});

/**
 * Version 2 adds, over version 1: a `profile` naming the dialect a file
 * targets, declared `units` and `y` direction, profile `parameters` on the
 * root, native Canvas IR drawings (`drawing` with ordered `group` and `op`
 * children) inside an entity, component pins (`component`, referenced by an
 * entity's `component`), resource revisions, an entity `owner` that makes
 * its subtree private to that participant under a restricted authority,
 * resource media types and digests, references to other documents
 * (`document`, named by an entity's `document`), and opaque preservation of
 * undeclared tags.
 */
function worldRoot(version: string) {
  return {
    identity: "stable",
    content: { mode: "element" },
    props: {
      type: "object",
      properties: {
        version: { type: "string", const: version },
        space: { type: "string", enum: ["2d", "3d"] },
        profile: id,
        units: { type: "string", enum: ["m", "px"] },
        y: { type: "string", enum: ["up", "down"] },
        defaultCamera: id,
        parameters: json,
      },
      required: ["version", "space"],
      additionalProperties: false,
    },
  } as const;
}

function entityOf(extra: Readonly<Record<string, JsonSchema>>) {
  return {
    identity: "stable",
    content: { mode: "element" },
    regionOwner: "owner",
    props: {
      type: "object",
      properties: {
        ...placement,
        kind: id,
        resource: id,
        component: id,
        document: id,
        owner: id,
        parameters: json,
        ...extra,
      },
      required: ["position", "kind"],
      additionalProperties: false,
    },
  } as const;
}

/** Native drawings: a `drawing` holds ordered `group` and `op` elements. */
const drawingParts = {
  drawing: {
    identity: "stable",
    content: { mode: "element", allowedTags: ["group", "op"] },
    props: { type: "object", properties: {}, additionalProperties: false },
  },
  group: leaf({ parent: id, meta: json }),
  op: {
    identity: "stable",
    content: { mode: "none" },
    props: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["fill", "stroke", "clear", "image", "text", "embed"] },
        group: id,
      },
      required: ["kind"],
      additionalProperties: true,
    },
  },
} as const;

const references = {
  component: leaf({ name: id, declaration: semver, implementation: semver }, [
    "name",
    "declaration",
  ]),
  resource: leaf(
    {
      uri: id,
      revision: id,
      type: { type: "string", pattern: "^[a-z]+/[a-zA-Z0-9.+-]+$" },
      digest: { type: "string", pattern: "^sha256-[A-Za-z0-9+/]+={0,2}$" },
    },
    ["uri"],
  ),
  document: leaf(
    { format: id, formatVersion: id, target: id, revision: { type: "integer", minimum: 0 } },
    ["format", "target"],
  ),
};

function worldDefinition(version: "2" | "3", entityProps: Readonly<Record<string, JsonSchema>>) {
  return {
    id: "canvas-ir.world",
    version,
    rootTag: "world",
    unknownComponents: "preserve",
    components: {
      world: worldRoot(version),
      entity: entityOf(entityProps),
      ...drawingParts,
      ...common,
      ...references,
    },
  } satisfies DocumentSchemaDefinition;
}

/** Version 2, kept so its files still open; they are upgraded on read. */
export const worldSchemaV2 = defineDocumentSchema(worldDefinition("2", {}));

/**
 * Version 3 adds an entity `rotation`: an `angle` in 2D, a quaternion
 * (`x`, `y`, `z`, `w`) in 3D. A child is placed and turned in its parent's
 * turned frame.
 */
export const worldSchemaDefinition = worldDefinition("3", {
  rotation: {
    type: "object",
    properties: { angle: coordinate, x: coordinate, y: coordinate, z: coordinate, w: coordinate },
    additionalProperties: false,
  },
});

export const worldSchema = defineDocumentSchema(worldSchemaDefinition);
