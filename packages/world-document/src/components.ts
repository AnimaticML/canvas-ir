import { defineDocumentSchema, DiagnosticError, validateDocument } from "ml-collab-codec";
import type { ChangeBuilder, JsonObject, JsonSchema, SchemaProfile } from "ml-collab-codec";
import type { WorldComponent, WorldEntity, WorldSnapshot } from "./model";

/** Who may run an action. The host maps people and agents to a role. */
export type ActionRole = "author" | "player" | "system";

/** A named operation on one instance: who may run it, its parameters, and what it may write. */
export interface ActionDeclaration {
  readonly role: ActionRole;
  readonly params?: JsonSchema;
  /** The instance parameters the action may change. */
  readonly writes: readonly string[];
}

/** Something an instance reports while it runs, such as a contact or a completed run. */
export interface EventDeclaration {
  readonly payload?: JsonSchema;
}

/**
 * A component declaration the host installed: its name, the version of the
 * authored data it reads and writes, the implementation version, the schema
 * of an instance's parameters, and its actions and events. It is plain data;
 * the code that runs actions is the implementation's. Installing and
 * admitting it is the host's job; the document only pins it.
 */
export interface ComponentDeclaration {
  readonly name: string;
  readonly declaration: string;
  readonly implementation: string;
  /** JSON Schema of an instance's `parameters`, checked by the Codec. */
  readonly properties?: JsonSchema;
  readonly actions?: Readonly<Record<string, ActionDeclaration>>;
  readonly events?: Readonly<Record<string, EventDeclaration>>;
  /** Invariants across parameters that the schema cannot state. */
  validate?(parameters: JsonObject): readonly string[];
}

const compiled = new WeakMap<ComponentDeclaration, SchemaProfile>();

function profileOf(declaration: ComponentDeclaration, properties: JsonSchema): SchemaProfile {
  let profile = compiled.get(declaration);
  if (!profile) {
    profile = defineDocumentSchema({
      id: declaration.name,
      version: declaration.declaration,
      rootTag: "parameters",
      components: {
        parameters: { identity: "none", content: { mode: "none" }, props: properties },
      },
    });
    compiled.set(declaration, profile);
  }
  return profile;
}

/** Problems with an instance's parameters under a declaration; empty when they are valid. */
export function parameterProblems(
  declaration: ComponentDeclaration,
  parameters: JsonObject,
): readonly string[] {
  const { properties } = declaration;
  const schema = properties
    ? validateDocument({ tag: "parameters", props: parameters }, profileOf(declaration, properties))
    : [];
  return [
    ...schema.map(({ path, message }) => {
      const field = path.replace(/^\$\.props\.?/, "");
      return field ? `${field}: ${message}` : message;
    }),
    ...(declaration.validate?.(parameters) ?? []),
  ];
}

export type ComponentStatus =
  /** The installed declaration reads the pinned data. */
  | {
      readonly state: "supported";
      readonly pin: WorldComponent;
      readonly declaration: ComponentDeclaration;
      /** False when another implementation version wrote the pin: data is readable, behavior may differ. */
      readonly sameImplementation: boolean;
    }
  /** The pinned data is readable but fails the installed declaration's validation. */
  | {
      readonly state: "invalid";
      readonly pin: WorldComponent;
      readonly problems: readonly string[];
    }
  /** No declaration with this name is installed. */
  | { readonly state: "missing"; readonly pin: WorldComponent; readonly reason: string }
  /** The installed declaration cannot read data of the pinned version. */
  | { readonly state: "incompatible"; readonly pin: WorldComponent; readonly reason: string };

function parse(version: string): [number, number, number] {
  const [major = 0, minor = 0, patch = 0] = version.split(".").map(Number);
  return [major, minor, patch];
}

/**
 * Whether a declaration installed at `installed` reads data pinned at
 * `pinned`: the same major version, and a minor version at least as new.
 * Newer minor versions only add optional properties.
 */
export function readsVersion(installed: string, pinned: string): boolean {
  const [major, minor] = parse(installed);
  const [pinnedMajor, pinnedMinor] = parse(pinned);
  return major === pinnedMajor && minor >= pinnedMinor;
}

function statusOf(
  pin: WorldComponent,
  entity: WorldEntity,
  catalog: readonly ComponentDeclaration[],
): ComponentStatus {
  const installed = catalog.filter(({ name }) => name === pin.name);
  if (installed.length === 0) {
    return { state: "missing", pin, reason: `${pin.name} is not installed` };
  }
  const declaration = installed.find((entry) => readsVersion(entry.declaration, pin.declaration));
  if (!declaration) {
    const versions = installed.map((entry) => entry.declaration).join(", ");
    const reason = `${pin.name} ${pin.declaration} was saved; installed ${versions} cannot read it`;
    return { state: "incompatible", pin, reason };
  }
  const problems = parameterProblems(declaration, entity.parameters ?? {});
  if (problems.length) {
    return { state: "invalid", pin, problems };
  }
  const sameImplementation =
    pin.implementation === undefined || pin.implementation === declaration.implementation;
  return { state: "supported", pin, declaration, sameImplementation };
}

/** The status of every entity that is an instance of a pinned component, by entity ID. */
export function componentStatus(
  world: WorldSnapshot,
  catalog: readonly ComponentDeclaration[],
): Map<string, ComponentStatus> {
  const statuses = new Map<string, ComponentStatus>();
  for (const entity of world.entities.values()) {
    const pin =
      entity.componentId === undefined ? undefined : world.components.get(entity.componentId);
    if (pin) {
      statuses.set(entity.id, statusOf(pin, entity, catalog));
    }
  }
  return statuses;
}

function sameJson(first: unknown, second: unknown): boolean {
  return JSON.stringify(first) === JSON.stringify(second);
}

/** Whether a candidate changes an instance's parameters or its pin. */
function writes(
  before: WorldSnapshot,
  after: WorldSnapshot,
  { id, pin }: { id: string; pin: WorldComponent },
): boolean {
  const next = after.entities.get(id);
  return (
    !sameJson(before.entities.get(id)?.parameters, next?.parameters) ||
    next?.componentId !== pin.id ||
    !sameJson(pin, after.components.get(pin.id))
  );
}

function why(status: Exclude<ComponentStatus, { state: "supported" }>): string {
  return status.state === "invalid" ? status.problems.join("; ") : status.reason;
}

/** Instances the host cannot read whose parameters or pin the candidate changes. */
function unreadableWrites(
  before: WorldSnapshot,
  after: WorldSnapshot,
  catalog: readonly ComponentDeclaration[],
): string[] {
  const problems: string[] = [];
  for (const [id, status] of componentStatus(before, catalog)) {
    if (status.state !== "supported" && writes(before, after, { id, pin: status.pin })) {
      problems.push(`${id} cannot be changed: ${why(status)}`);
    }
  }
  return problems;
}

/**
 * Instances a candidate adds or writes that it leaves unreadable: invalid
 * data, or a component that is not installed or cannot read the pin.
 */
function unreadableResults(
  before: WorldSnapshot,
  after: WorldSnapshot,
  catalog: readonly ComponentDeclaration[],
): string[] {
  const earlier = componentStatus(before, catalog);
  const problems: string[] = [];
  for (const [id, status] of componentStatus(after, catalog)) {
    const was = earlier.get(id);
    const touched = !was || writes(before, after, { id, pin: was.pin });
    if (status.state !== "supported" && touched && was?.state !== status.state) {
      problems.push(`${id} cannot be written: ${why(status)}`);
    }
  }
  return problems;
}

/**
 * Refuse a candidate that changes the authored parameters or pin of a
 * component the host cannot read, or that leaves an instance it writes
 * unreadable. Placement and every other element stay editable. Call it
 * before replacing the saved document.
 */
export function checkComponentWrites(
  before: WorldSnapshot,
  after: WorldSnapshot,
  catalog: readonly ComponentDeclaration[],
): void {
  const problems = [
    ...unreadableWrites(before, after, catalog),
    ...unreadableResults(before, after, catalog),
  ];
  if (problems.length) {
    throw new DiagnosticError(
      problems.map((message) => ({ code: "invalidValue", path: "component", message })),
    );
  }
}

/** Pin a component at an installed declaration, adding the pin or moving it to that version. */
export function pinComponent(
  builder: ChangeBuilder,
  pinId: string,
  declaration: ComponentDeclaration,
): void {
  const row = builder.read(pinId);
  const props = {
    name: declaration.name,
    declaration: declaration.declaration,
    implementation: declaration.implementation,
  };
  if (row === undefined) {
    const root = builder.read("$root");
    builder.insertNode("$root", root?.children.length ?? 0, { tag: "component", id: pinId, props });
    return;
  }
  for (const [key, value] of Object.entries(props)) {
    if (row.props[key] !== value) {
      builder.set(pinId, key, value);
    }
  }
}
