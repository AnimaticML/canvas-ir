import { defineDocumentSchema } from "ml-collab-codec";
import type { DocumentSchemaDefinition } from "ml-collab-codec";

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

export const worldSchemaDefinition = {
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
        properties: {
          ...placement,
          kind: id,
          resource: id,
          parameters: { type: "object", additionalProperties: true },
        },
        required: ["position", "kind"],
        additionalProperties: false,
      },
    },
    resource: {
      identity: "stable",
      content: { mode: "none" },
      props: {
        type: "object",
        properties: { uri: id },
        required: ["uri"],
        additionalProperties: false,
      },
    },
    camera: {
      identity: "stable",
      content: { mode: "none" },
      props: {
        type: "object",
        properties: { ...placement, target: id },
        required: ["position", "target"],
        additionalProperties: false,
      },
    },
    view: {
      identity: "stable",
      content: { mode: "none" },
      props: {
        type: "object",
        properties: { camera: id },
        additionalProperties: false,
      },
    },
  },
} satisfies DocumentSchemaDefinition;

export const worldSchema = defineDocumentSchema(worldSchemaDefinition);
