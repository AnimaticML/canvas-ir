import { ROOT_ID } from "ml-collab-codec";
import type { Diagnostic, JsonObject, Result, Table, TableNode } from "ml-collab-codec";

export interface WorldPosition {
  readonly x: number;
  readonly y: number;
  readonly z?: number;
}

interface Placement {
  readonly id: string;
  readonly parentId?: string;
  readonly relativeTo?: string;
  readonly position: WorldPosition;
  readonly worldPosition: WorldPosition;
}

export interface WorldEntity extends Placement {
  readonly kind: string;
  readonly resourceId?: string;
  readonly parameters?: JsonObject;
}

export interface WorldCamera extends Placement {
  readonly targetId: string;
}

export interface WorldView {
  readonly id: string;
  readonly cameraId: string;
  readonly cameraOverrideId?: string;
}

export interface WorldSnapshot {
  readonly id: string;
  readonly space: "2d" | "3d";
  readonly defaultCameraId?: string;
  readonly entities: ReadonlyMap<string, WorldEntity>;
  readonly resources: ReadonlyMap<string, string>;
  readonly cameras: ReadonlyMap<string, WorldCamera>;
  readonly views: ReadonlyMap<string, WorldView>;
}

function required<T>(value: T | undefined, detail: string): T {
  if (value === undefined) {
    throw new Error(detail);
  }
  return value;
}

function reference(row: TableNode, property: string): string | undefined {
  const value = row.props[property];
  return typeof value === "string" ? value : undefined;
}

function requiredReference(row: TableNode, property: string): string {
  return required(reference(row, property), `Missing ${property} on ${row.id}`);
}

function container(row: TableNode): string | undefined {
  return row.parentId === ROOT_ID ? undefined : (row.parentId ?? undefined);
}

function positionOf(row: TableNode): WorldPosition {
  const raw = row.props.position as unknown as WorldPosition;
  return { x: raw.x, y: raw.y, ...(typeof raw.z === "number" ? { z: raw.z } : {}) };
}

type Issue = Pick<Diagnostic, "code" | "message">;

function diagnostic(row: TableNode, property: string, issue: Issue): Diagnostic {
  const id = row.rootId ?? row.id;
  return { ...issue, path: `${id}.${property}`, nodeId: id };
}

function checkReferences(
  table: Table,
  root: TableNode,
  space: WorldSnapshot["space"],
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  function check(row: TableNode, property: string, tag: string): void {
    const id = reference(row, property);
    if (id !== undefined && table.get(id)?.tag !== tag) {
      diagnostics.push(
        diagnostic(row, property, {
          code: "danglingReference",
          message: `Expected a ${tag} with id "${id}"`,
        }),
      );
    }
  }

  check(root, "defaultCamera", "camera");
  for (const row of table.values()) {
    checkRowReferences(row, check);
    diagnostics.push(
      ...validatePlacement(row, {
        space,
        hasDefaultCamera: reference(root, "defaultCamera") !== undefined,
      }),
    );
  }
  return diagnostics;
}

function checkRowReferences(
  row: TableNode,
  check: (row: TableNode, property: string, tag: string) => void,
): void {
  if (row.tag === "entity") {
    check(row, "resource", "resource");
  }
  if (row.tag === "camera") {
    check(row, "target", "entity");
  }
  if (row.tag === "view") {
    check(row, "camera", "camera");
  }
  if (isPlaced(row)) {
    check(row, "relativeTo", "entity");
  }
}

function isPlaced(row: TableNode): boolean {
  return row.tag === "entity" || row.tag === "camera";
}

function validatePlacement(
  row: TableNode,
  world: { space: WorldSnapshot["space"]; hasDefaultCamera: boolean },
): Diagnostic[] {
  if (row.tag === "view" && !world.hasDefaultCamera && reference(row, "camera") === undefined) {
    return [
      diagnostic(row, "camera", {
        code: "missingRequired",
        message: "Set a view camera or a world default camera",
      }),
    ];
  }
  if (isPlaced(row) && world.space === "2d" && positionOf(row).z !== undefined) {
    return [
      diagnostic(row, "position.z", {
        code: "invalidValue",
        message: "A 2D position has only x and y",
      }),
    ];
  }
  return [];
}

class Placements {
  readonly rows = new Map<string, Placement>();

  constructor(
    private readonly table: Table,
    private readonly space: WorldSnapshot["space"],
  ) {}

  resolve(row: TableNode): Diagnostic | undefined {
    const chain = new Map<string, TableNode>();
    let cursor: TableNode | undefined = row;
    while (cursor && !this.rows.has(cursor.id)) {
      if (chain.has(cursor.id)) {
        return diagnostic(cursor, "relativeTo", {
          code: "cycleDetected",
          message: `Placement cycle through ${[...chain.keys(), cursor.id].join(" → ")}`,
        });
      }
      chain.set(cursor.id, cursor);
      const parent: string | undefined = reference(cursor, "relativeTo") ?? container(cursor);
      cursor = parent === undefined ? undefined : this.table.get(parent);
    }
    const origin = cursor === undefined ? undefined : this.rows.get(cursor.id)?.worldPosition;
    return this.place([...chain.values()].reverse(), origin);
  }

  private place(chain: readonly TableNode[], initial?: WorldPosition): Diagnostic | undefined {
    let origin = initial;
    for (const node of chain) {
      const position = positionOf(node);
      const worldPosition = this.offset(position, origin);
      if (!Object.values(worldPosition).every(Number.isFinite)) {
        return diagnostic(node, "position", {
          code: "invalidValue",
          message: "World position exceeds finite coordinate range",
        });
      }
      const relativeTo = reference(node, "relativeTo");
      const parentId = container(node);
      this.rows.set(node.id, {
        id: node.id,
        ...(parentId === undefined ? {} : { parentId }),
        ...(relativeTo === undefined ? {} : { relativeTo }),
        position,
        worldPosition,
      });
      origin = worldPosition;
    }
    return undefined;
  }

  private offset(position: WorldPosition, origin: WorldPosition = { x: 0, y: 0 }): WorldPosition {
    return {
      x: origin.x + position.x,
      y: origin.y + position.y,
      ...(this.space === "3d" ? { z: (origin.z ?? 0) + (position.z ?? 0) } : {}),
    };
  }
}

function resolvePositions(
  table: Table,
  space: WorldSnapshot["space"],
): Result<Map<string, Placement>> {
  const placements = new Placements(table, space);
  for (const row of table.values()) {
    if (!isPlaced(row)) {
      continue;
    }
    const issue = placements.resolve(row);
    if (issue) {
      return { ok: false, diagnostics: [issue] };
    }
  }
  return { ok: true, value: placements.rows, diagnostics: [] };
}

function entity(row: TableNode, placement: Placement): WorldEntity {
  const resourceId = reference(row, "resource");
  const parameters = row.props.parameters as JsonObject | null | undefined;
  return {
    ...placement,
    kind: requiredReference(row, "kind"),
    ...(resourceId !== undefined ? { resourceId } : {}),
    ...(parameters !== undefined && parameters !== null ? { parameters } : {}),
  };
}

function view(row: TableNode, root: TableNode): WorldView {
  const cameraOverrideId = reference(row, "camera");
  return {
    id: row.id,
    cameraId: cameraOverrideId ?? requiredReference(root, "defaultCamera"),
    ...(cameraOverrideId === undefined ? {} : { cameraOverrideId }),
  };
}

function projectRows(table: Table, root: TableNode, placements: Map<string, Placement>) {
  const entities = new Map<string, WorldEntity>();
  const resources = new Map<string, string>();
  const cameras = new Map<string, WorldCamera>();
  const views = new Map<string, WorldView>();
  for (const row of table.values()) {
    switch (row.tag) {
      case "entity":
        entities.set(
          row.id,
          entity(row, required(placements.get(row.id), `Missing placement for ${row.id}`)),
        );
        break;
      case "camera":
        cameras.set(row.id, {
          ...required(placements.get(row.id), `Missing placement for ${row.id}`),
          targetId: requiredReference(row, "target"),
        });
        break;
      case "resource":
        resources.set(row.id, requiredReference(row, "uri"));
        break;
      case "view":
        views.set(row.id, view(row, root));
        break;
    }
  }
  return { entities, resources, cameras, views };
}

// Called after Codec has verified the row shapes.
export function projectValidatedTable(table: Table): Result<WorldSnapshot> {
  const root = required(table.get(ROOT_ID), "Missing world root");
  const space = root.props.space as WorldSnapshot["space"];
  const diagnostics = checkReferences(table, root, space);
  if (diagnostics.length) {
    return { ok: false, diagnostics };
  }
  const resolved = resolvePositions(table, space);
  if (!resolved.ok) {
    return resolved;
  }
  const id = required(root.rootId, "Missing world identity");
  const defaultCameraId = reference(root, "defaultCamera");
  return {
    ok: true,
    value: {
      id,
      space,
      ...(defaultCameraId === undefined ? {} : { defaultCameraId }),
      ...projectRows(table, root, resolved.value),
    },
    diagnostics: [],
  };
}
