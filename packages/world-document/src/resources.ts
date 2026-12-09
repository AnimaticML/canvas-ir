import type { WorldDocumentRef, WorldResource } from "./model";

/** Where a resource stands for this host. */
export type ResourceReadiness =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly bytes: Uint8Array }
  | { readonly state: "missing"; readonly reason: string }
  | { readonly state: "forbidden"; readonly reason: string }
  /** The content differs from what the document was authored against. */
  | { readonly state: "mismatch"; readonly expected: string; readonly actual: string };

/** `sha256-` and the base64 SHA-256 of some content, the form a resource's `digest` takes. */
export async function digestOf(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `sha256-${btoa(String.fromCharCode(...hash))}`;
}

/** The host's fetch: a status code and, when it is 200, the content. */
export type ResourceFetch = (
  uri: string,
) => Promise<{ readonly status: number; readonly bytes?: Uint8Array }>;

type Response = Awaited<ReturnType<ResourceFetch>>;

/** What a response means before its content is checked. */
function classify(resource: WorldResource, response: Response): ResourceReadiness {
  if (response.status === 401 || response.status === 403) {
    return { state: "forbidden", reason: `${resource.uri} needs access` };
  }
  if (response.status !== 200 || !response.bytes) {
    return { state: "missing", reason: `${resource.uri} answered ${String(response.status)}` };
  }
  return { state: "ready", bytes: response.bytes };
}

async function settle(resource: WorldResource, fetch: ResourceFetch): Promise<ResourceReadiness> {
  let response: Response;
  try {
    response = await fetch(resource.uri);
  } catch (error) {
    return { state: "missing", reason: error instanceof Error ? error.message : String(error) };
  }
  const result = classify(resource, response);
  if (result.state !== "ready" || resource.digest === undefined) {
    return result;
  }
  const actual = await digestOf(result.bytes);
  return actual === resource.digest
    ? result
    : { state: "mismatch", expected: resource.digest, actual };
}

/**
 * Loads a World's resources through the host's fetch and reports each one as
 * loading, ready, missing, forbidden or mismatched. Nothing is guessed: a
 * resource whose content fails its digest is not used.
 */
export class ResourceLoader {
  private readonly states = new Map<string, ResourceReadiness>();

  constructor(private readonly fetch: ResourceFetch) {}

  status(id: string): ResourceReadiness | undefined {
    return this.states.get(id);
  }

  async load(resource: WorldResource): Promise<ResourceReadiness> {
    this.states.set(resource.id, { state: "loading" });
    const settled = await settle(resource, this.fetch);
    this.states.set(resource.id, settled);
    return settled;
  }
}

/** A document a host can open, as of one revision. */
export interface OpenedDocument {
  readonly format: string;
  readonly formatVersion: string;
  readonly revision: number;
  readonly content: unknown;
}

/** The host's access to other documents, under the viewer's own permissions. */
export interface DocumentSource {
  open(target: string, revision?: number): OpenedDocument | "missing" | "forbidden" | "unavailable";
}

export type DocumentReadiness =
  | { readonly state: "ready"; readonly document: OpenedDocument }
  | {
      readonly state: "missing" | "forbidden" | "unavailable" | "unsupported";
      readonly reason: string;
    };

/**
 * Open what a `document` reference points to: the pinned revision, or the
 * latest when it has none. A wrong format, a format version this host does
 * not read, a document the viewer may not open, and a revision no longer
 * kept are each reported.
 */
export function resolveDocument(
  ref: WorldDocumentRef,
  source: DocumentSource,
  reads: (format: string, version: string) => boolean,
): DocumentReadiness {
  const opened = source.open(ref.target, ref.revision);
  if (typeof opened === "string") {
    const at = ref.revision === undefined ? "" : ` at revision ${String(ref.revision)}`;
    return { state: opened, reason: `${ref.target}${at} is ${opened}` };
  }
  if (opened.format !== ref.format) {
    return {
      state: "unsupported",
      reason: `${ref.target} is ${opened.format}, not ${ref.format}`,
    };
  }
  if (!reads(opened.format, opened.formatVersion)) {
    return {
      state: "unsupported",
      reason: `${opened.format} ${opened.formatVersion} cannot be read here`,
    };
  }
  return { state: "ready", document: opened };
}
