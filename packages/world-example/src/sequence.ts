import type { WorldSnapshot } from "@canvas-ir/world-document";
import type { SourceRange } from "@canvas-ir/runtime";
import {
  decodeDocumentJson,
  defineDocumentSchema,
  DiagnosticError,
  isComponentNode,
  parseDocument,
  serializeDocument,
} from "ml-collab-codec";
import type { DocumentModel, Result } from "ml-collab-codec";

const id = { type: "string", minLength: 1 } as const;

const seconds = { type: "number" } as const;

const positive = { type: "number", exclusiveMinimum: 0 } as const;

/**
 * A host document that cuts a World: each `shot` places one of the World's
 * views (an occurrence) on the sequence's time line. The World does not
 * know about it; the sequence names the World it cuts by document ID.
 */
export const sequenceSchema = defineDocumentSchema({
  id: "canvas-ir.sequence",
  version: "1",
  rootTag: "sequence",
  components: {
    sequence: {
      identity: "stable",
      content: { mode: "element", allowedTags: ["shot"] },
      props: {
        type: "object",
        properties: { version: { type: "string", const: "1" }, world: id },
        required: ["version", "world"],
        additionalProperties: false,
      },
    },
    shot: {
      identity: "stable",
      content: { mode: "none" },
      props: {
        type: "object",
        properties: {
          view: id,
          parentStart: seconds,
          sourceStart: seconds,
          duration: positive,
          rate: positive,
        },
        required: ["view", "parentStart", "sourceStart", "duration"],
        additionalProperties: false,
      },
    },
  },
});

export interface Shot {
  readonly id: string;
  readonly view: string;
  readonly range: SourceRange;
}

export interface Sequence {
  readonly id: string;
  readonly worldId: string;
  readonly shots: readonly Shot[];
  readonly model: DocumentModel;
}

function read(parsed: Result<DocumentModel>): Sequence {
  if (!parsed.ok) {
    throw new DiagnosticError(parsed.diagnostics);
  }
  const { root } = parsed.value;
  const shots = (root.content ?? []).filter(isComponentNode).map((node) => {
    const { view, parentStart, sourceStart, duration, rate } = node.props as {
      view: string;
      parentStart: number;
      sourceStart: number;
      duration: number;
      rate?: number;
    };
    const range = { parentStart, sourceStart, duration, ...(rate === undefined ? {} : { rate }) };
    return { id: node.id ?? "", view, range };
  });
  return {
    id: root.id ?? "",
    worldId: root.props.world as string,
    shots,
    model: parsed.value,
  };
}

export function openSequenceSource(source: string): Sequence {
  return read(parseDocument(source, sequenceSchema));
}

export function openSequenceJson(json: unknown): Sequence {
  return read(decodeDocumentJson(json, sequenceSchema));
}

export function sequenceToSource(sequence: Sequence): string {
  return serializeDocument(sequence.model, sequenceSchema);
}

/**
 * Resolve the sequence against the World it cuts: the time range of each
 * view it places. A view is one occurrence, so it appears in one shot; a
 * reprise is a second view in the World.
 */
export function shotRanges(sequence: Sequence, world: WorldSnapshot): Map<string, SourceRange> {
  if (sequence.worldId !== world.id) {
    throw new Error(`Sequence "${sequence.id}" cuts "${sequence.worldId}", not "${world.id}"`);
  }
  const ranges = new Map<string, SourceRange>();
  for (const shot of sequence.shots) {
    if (!world.views.has(shot.view)) {
      throw new Error(`Shot "${shot.id}" places a missing view "${shot.view}"`);
    }
    if (ranges.has(shot.view)) {
      throw new Error(`Shot "${shot.id}" places view "${shot.view}" a second time`);
    }
    ranges.set(shot.view, shot.range);
  }
  return ranges;
}
