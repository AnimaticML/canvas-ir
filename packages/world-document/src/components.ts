import { DiagnosticError } from "ml-collab-codec";
import type { ChangeBuilder, JsonObject } from "ml-collab-codec";
import type { WorldComponent, WorldEntity, WorldSnapshot } from "./model";

/**
 * A component declaration the host installed: its name, the version of the
 * authored data it reads and writes, the implementation version, and the
 * validation of an instance's parameters. Installing and admitting it is the
 * host's job; the document only pins it.
 */
export interface ComponentDeclaration {
  readonly name: string;
  readonly declaration: string;
  readonly implementation: string;
  /** Problems with an instance's parameters; empty when they are valid. */
  validate(parameters: JsonObject): readonly string[];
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
  const problems = declaration.validate(entity.parameters ?? {});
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

/**
 * Refuse a candidate that changes the authored parameters or pin of a
 * component the host cannot read. Placement and every other element stay
 * editable. Call it before replacing the saved document.
 */
export function checkComponentWrites(
  before: WorldSnapshot,
  after: WorldSnapshot,
  catalog: readonly ComponentDeclaration[],
): void {
  const problems: string[] = [];
  for (const [id, status] of componentStatus(before, catalog)) {
    if (status.state !== "supported" && writes(before, after, { id, pin: status.pin })) {
      const why = status.state === "invalid" ? status.problems.join("; ") : status.reason;
      problems.push(`${id} cannot be changed: ${why}`);
    }
  }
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
