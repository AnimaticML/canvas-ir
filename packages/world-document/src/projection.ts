import { ROOT_ID } from "ml-collab-codec";
import type { Diagnostic, JsonObject, Result, Table, TableNode } from "ml-collab-codec";
import { checkReferences } from "./checks";
import { drawingFromRows } from "./drawing";
import {
  container,
  diagnostic,
  drawingsOf,
  isDeclared,
  isPlaced,
  positionOf,
  reference,
  required,
  requiredReference,
} from "./model";
import type {
  Placement,
  WorldCamera,
  WorldComponent,
  WorldDrawing,
  WorldEntity,
  WorldOpaque,
  WorldPosition,
  WorldSnapshot,
  WorldView,
} from "./model";

export type {
  WorldCamera,
  WorldComponent,
  WorldDrawing,
  WorldEntity,
  WorldOpaque,
  WorldPosition,
  WorldSnapshot,
  WorldView,
} from "./model";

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

function entity(table: Table, row: TableNode, placement: Placement): WorldEntity {
  const resourceId = reference(row, "resource");
  const [drawingId] = drawingsOf(table, row);
  const componentId = reference(row, "component");
  const owner = reference(row, "owner");
  const parameters = row.props.parameters as JsonObject | null | undefined;
  return {
    ...placement,
    kind: requiredReference(row, "kind"),
    ...(resourceId !== undefined ? { resourceId } : {}),
    ...(parameters !== undefined && parameters !== null ? { parameters } : {}),
    ...(componentId === undefined ? {} : { componentId }),
    ...(drawingId === undefined ? {} : { drawingId }),
    ...(owner === undefined ? {} : { owner }),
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

class Rows {
  readonly entities = new Map<string, WorldEntity>();

  readonly resources = new Map<string, string>();

  readonly resourceRevisions = new Map<string, string>();

  readonly components = new Map<string, WorldComponent>();

  readonly cameras = new Map<string, WorldCamera>();

  readonly views = new Map<string, WorldView>();

  readonly drawings = new Map<string, WorldDrawing>();

  readonly opaque = new Map<string, WorldOpaque>();

  constructor(
    private readonly table: Table,
    private readonly root: TableNode,
    private readonly placements: Map<string, Placement>,
  ) {}

  private placement(row: TableNode): Placement {
    return required(this.placements.get(row.id), `Missing placement for ${row.id}`);
  }

  add(row: TableNode): void {
    const { table } = this;
    switch (row.tag) {
      case "drawing":
        this.drawings.set(row.id, {
          id: row.id,
          entityId: required(row.parentId ?? undefined, `Missing entity for ${row.id}`),
          document: drawingFromRows(table, row),
        });
        return;
      case "entity":
        this.entities.set(row.id, entity(table, row, this.placement(row)));
        return;
      case "camera":
        this.cameras.set(row.id, {
          ...this.placement(row),
          targetId: requiredReference(row, "target"),
        });
        return;
      default:
        this.addOther(row);
    }
  }

  private addResource(row: TableNode): void {
    this.resources.set(row.id, requiredReference(row, "uri"));
    const revision = reference(row, "revision");
    if (revision !== undefined) {
      this.resourceRevisions.set(row.id, revision);
    }
  }

  private addOther(row: TableNode): void {
    if (row.tag === "resource") {
      this.addResource(row);
    } else if (row.tag === "component") {
      this.components.set(row.id, componentOf(row));
    } else if (row.tag === "view") {
      this.views.set(row.id, view(row, this.root));
    } else {
      const parent = row.parentId === null ? undefined : this.table.get(row.parentId);
      if (!isDeclared(row.tag) && parent && isDeclared(parent.tag)) {
        this.opaque.set(row.id, opaqueRow(row, parent));
      }
    }
  }
}

function projectRows(table: Table, root: TableNode, placements: Map<string, Placement>) {
  const rows = new Rows(table, root, placements);
  for (const row of table.values()) {
    rows.add(row);
  }
  const { entities, resources, resourceRevisions, components, cameras, views, drawings, opaque } =
    rows;
  return { entities, resources, resourceRevisions, components, cameras, views, drawings, opaque };
}

function componentOf(row: TableNode): WorldComponent {
  const implementation = reference(row, "implementation");
  return {
    id: row.id,
    name: requiredReference(row, "name"),
    declaration: requiredReference(row, "declaration"),
    ...(implementation === undefined ? {} : { implementation }),
  };
}

function opaqueRow(row: TableNode, parent: TableNode): WorldOpaque {
  return {
    id: row.id,
    tag: row.tag,
    ...(parent.id === ROOT_ID ? {} : { parentId: parent.id }),
  };
}

function rootFields(root: TableNode) {
  const { profile, units, y, parameters } = root.props as Partial<
    Pick<WorldSnapshot, "profile" | "units" | "y" | "parameters">
  >;
  return {
    ...(profile === undefined ? {} : { profile }),
    ...(units === undefined ? {} : { units }),
    ...(y === undefined ? {} : { y }),
    ...(parameters === undefined ? {} : { parameters }),
  };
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
      ...rootFields(root),
      ...(defaultCameraId === undefined ? {} : { defaultCameraId }),
      ...projectRows(table, root, resolved.value),
    },
    diagnostics: [],
  };
}
