// Fail-closed reading of what a host sends a guest: accepted transitions and
// receipts, as they arrive over a transport. Anything malformed, for another
// document or history, is refused before a client sees it. A transition's
// request part is read by the Codec's own request decoder.
import { CONTROL_PROFILE, OPERATION_FORMAT, decodeRequest, isReplicaId } from "ml-collab-codec";
import type { ReceiptEvent, TransitionEvent } from "ml-collab-codec";

/** The document and history a guest joined. */
export interface WireScope {
  readonly documentId: string;
  readonly historyEpoch: string;
}

type Fields = Readonly<Record<string, unknown>>;

function fields(value: unknown, what: string): Fields {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error(`A ${what} must be an object`);
  }
  return value as Fields;
}

function count(value: unknown, what: string, least = 0): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < least) {
    throw new Error(`${what} must be a whole number of at least ${String(least)}`);
  }
  return value;
}

function inScope(value: Fields, scope: WireScope, type: string): void {
  if (value.type !== type) {
    throw new Error(`Expected a ${type}`);
  }
  if (value.documentId !== scope.documentId || value.historyEpoch !== scope.historyEpoch) {
    throw new Error(`The ${type} is for another document or history`);
  }
}

function requestId(value: unknown): { replica: string; seq: number } {
  const id = fields(value, "request");
  if (!isReplicaId(id.replica)) {
    throw new Error("A request must name its replica");
  }
  return { replica: id.replica, seq: count(id.seq, "A request's seq", 1) };
}

/** An accepted transition from the host. */
export function readTransition(value: unknown, scope: WireScope): TransitionEvent {
  const event = fields(value, "transition");
  inScope(event, scope, "transition");
  const revision = count(event.revision, "A transition's revision", 1);
  if (typeof event.actor !== "string" || !event.actor) {
    throw new Error("A transition must name its actor");
  }
  const { replica, seq } = requestId(event.request);
  const { changes, meta } = decodeRequest({
    profile: CONTROL_PROFILE,
    opFormat: OPERATION_FORMAT,
    ...scope,
    replica,
    seq,
    baseRevision: revision - 1,
    changes: event.changes,
    meta: event.meta,
  });
  return {
    type: "transition",
    ...scope,
    revision,
    request: { replica, seq },
    actor: event.actor,
    meta,
    changes,
  };
}

const OUTCOMES = new Set(["applied", "alreadySatisfied", "rejected"]);

/** The host's decision on one of this guest's requests. */
export function readReceipt(value: unknown, scope: WireScope): ReceiptEvent {
  const event = fields(value, "receipt");
  inScope(event, scope, "receipt");
  const outcome = event.outcome as ReceiptEvent["outcome"];
  if (!OUTCOMES.has(outcome)) {
    throw new Error("A receipt must say applied, alreadySatisfied or rejected");
  }
  const committed =
    outcome === "applied"
      ? count(event.committedRevision, "An applied receipt's revision", 1)
      : undefined;
  if (event.reason !== undefined && typeof event.reason !== "string") {
    throw new Error("A receipt's reason must be text");
  }
  return {
    type: "receipt",
    ...scope,
    request: requestId(event.request),
    outcome,
    evaluatedRevision: count(event.evaluatedRevision, "A receipt's evaluated revision"),
    ...(committed !== undefined && { committedRevision: committed }),
    ...(typeof event.reason === "string" && { reason: event.reason }),
  };
}
