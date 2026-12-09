import { defineDocumentSchema, DiagnosticError, validateDocument } from "ml-collab-codec";
import type { Change, ChangeBuilder, JsonObject } from "ml-collab-codec";
import { componentStatus } from "./components";
import type { ActionRole, ComponentDeclaration } from "./components";
import type { WorldEntity, WorldSnapshot } from "./model";

/** What an action handler gets: the World as read, the instance, and checked parameters. */
export interface ActionCall {
  readonly world: WorldSnapshot;
  readonly entity: WorldEntity;
  readonly params: JsonObject;
}

export type ActionHandler = (builder: ChangeBuilder, call: ActionCall) => void;

/** The code for one implementation version of a component: a handler per declared action. */
export interface ComponentImplementation {
  readonly name: string;
  readonly implementation: string;
  readonly actions: Readonly<Record<string, ActionHandler>>;
}

function key(name: string, version: string): string {
  return `${name}@${version}`;
}

/**
 * The components a host has installed. Entries can be added while documents
 * are open; a room and its clients must install the same entries before
 * admitting instances of them. Pins in the document carry no code.
 */
export class ComponentCatalog {
  private readonly installed: ComponentDeclaration[] = [];

  private readonly code = new Map<string, ComponentImplementation>();

  constructor(declarations: readonly ComponentDeclaration[] = []) {
    for (const declaration of declarations) {
      this.install(declaration);
    }
  }

  get declarations(): readonly ComponentDeclaration[] {
    return this.installed;
  }

  install(declaration: ComponentDeclaration, implementation?: ComponentImplementation): void {
    const at = this.installed.findIndex(
      (entry) => entry.name === declaration.name && entry.declaration === declaration.declaration,
    );
    if (at >= 0) {
      this.installed[at] = declaration;
    } else {
      this.installed.push(declaration);
    }
    if (implementation) {
      this.code.set(key(implementation.name, implementation.implementation), implementation);
    }
  }

  implementationOf(declaration: ComponentDeclaration): ComponentImplementation | undefined {
    return this.code.get(key(declaration.name, declaration.implementation));
  }
}

/** A request to run one action on one instance. */
export interface ActionRequest {
  readonly entityId: string;
  readonly action: string;
  readonly params?: JsonObject;
  readonly role: ActionRole;
}

function fail(message: string): never {
  throw new DiagnosticError([{ code: "invalidValue", path: "action", message }]);
}

/** Whether a role may run an action declared for `declared`. The system may run any. */
export function mayRun(role: ActionRole, declared: ActionRole): boolean {
  return role === "system" || role === declared;
}

function paramProblems(declaration: ComponentDeclaration, name: string, params: JsonObject) {
  const schema = declaration.actions?.[name]?.params;
  if (!schema) {
    return Object.keys(params).length ? ["This action takes no parameters"] : [];
  }
  const profile = defineDocumentSchema({
    id: `${declaration.name}.${name}`,
    version: declaration.declaration,
    rootTag: "params",
    components: { params: { identity: "none", content: { mode: "none" }, props: schema } },
  });
  return validateDocument({ tag: "params", props: params }, profile).map(({ message }) => message);
}

/** The changes an action made outside the parameters it declared it writes. */
export function undeclaredWrites(
  changes: readonly Change[],
  entityId: string,
  writes: readonly string[],
): Change[] {
  return changes.filter(
    (change) =>
      change.kind !== "set" ||
      change.node !== entityId ||
      change.path[0] !== "parameters" ||
      !writes.includes(String(change.path[1])),
  );
}

function resolve(world: WorldSnapshot, catalog: ComponentCatalog, request: ActionRequest) {
  const status = componentStatus(world, catalog.declarations).get(request.entityId);
  const entity = world.entities.get(request.entityId);
  if (!status || !entity) {
    fail(`${request.entityId} is not a component instance`);
  }
  if (status.state !== "supported") {
    fail(`${request.entityId} is read-only: its component is ${status.state}`);
  }
  const { declaration } = status;
  const action = declaration.actions?.[request.action];
  if (!action) {
    fail(`${declaration.name} has no action ${request.action}`);
  }
  if (!mayRun(request.role, action.role)) {
    fail(`${request.action} needs the ${action.role} role`);
  }
  return { entity, declaration, action };
}

/**
 * Run a declared action through its installed implementation, in one
 * transaction. It refuses read-only instances, undeclared actions, the wrong
 * role, invalid parameters and writes outside what the action declares.
 */
export function runAction(
  builder: ChangeBuilder,
  world: WorldSnapshot,
  context: { readonly catalog: ComponentCatalog; readonly request: ActionRequest },
): void {
  const { catalog, request } = context;
  const { entity, declaration, action } = resolve(world, catalog, request);
  const params = request.params ?? {};
  const problems = paramProblems(declaration, request.action, params);
  if (problems.length) {
    fail(problems.join("; "));
  }
  const handler = catalog.implementationOf(declaration)?.actions[request.action];
  if (!handler) {
    fail(`${declaration.name} ${declaration.implementation} is not loaded`);
  }
  const start = builder.changes.length;
  handler(builder, { world, entity, params });
  if (undeclaredWrites(builder.changes.slice(start), entity.id, action.writes).length) {
    fail(`${request.action} wrote outside ${action.writes.join(", ")}`);
  }
}
