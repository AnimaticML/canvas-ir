import { ROOT_ID } from "ml-collab-codec";
import type { Diagnostic, JsonObject, Result, Table, TableNode } from "ml-collab-codec";
import { checkReferences } from "./checks";
import { drawingFromRows } from "./drawing";
import { componentOf, documentOf, opaqueRow, resourceOf } from "./leaves";
import { compose, rotate, rotationOf } from "./rotation";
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
  WorldDocumentRef,
  WorldDrawing,
  WorldEntity,
  WorldOpaque,
  WorldPosition,
  WorldResource,
  WorldSnapshot,
  WorldView,
} from "./model";

export type {
  WorldRotation,
  WorldCamera,
  WorldComponent,
  WorldDocumentRef,
  WorldDrawing,
  WorldEntity,
  WorldOpaque,
  WorldPosition,
  WorldResource,
  WorldSnapshot,
  WorldView,
} from "./model";

/** Where a parent is and how it is turned: the frame its children are placed in. */
type Frame = Pick<Placement, "worldPosition" | "worldRotation">;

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
    const origin = cursor === undefined ? undefined : this.rows.get(cursor.id);
    return this.place([...chain.values()].reverse(), origin);
  }

  private place(chain: readonly TableNode[], initial?: Frame): Diagnostic | undefined {
    let origin = initial;
    for (const node of chain) {
      const placed = this.placeOne(node, origin);
      if (!("worldPosition" in placed)) {
        return placed;
      }
      this.rows.set(node.id, placed);
      origin = placed;
    }
    return undefined;
  }

  /** One element in its parent's frame, or the issue with its placement. */
  private placeOne(node: TableNode, origin?: Frame): Placement | Diagnostic {
    const position = positionOf(node);
    const { rotation, issue } = rotationOf(node, this.space);
    if (issue) {
      return issue;
    }
    const worldPosition = this.offset(position, origin);
    if (!Object.values(worldPosition).every(Number.isFinite)) {
      return diagnostic(node, "position", {
        code: "invalidValue",
        message: "World position exceeds finite coordinate range",
      });
    }
    const worldRotation = compose(origin?.worldRotation, rotation);
    const relativeTo = reference(node, "relativeTo");
    const parentId = container(node);
    return {
      id: node.id,
      ...(parentId === undefined ? {} : { parentId }),
      ...(relativeTo === undefined ? {} : { relativeTo }),
      position,
      worldPosition,
      ...(rotation === undefined ? {} : { rotation }),
      ...(worldRotation === undefined ? {} : { worldRotation }),
    };
  }

  private offset(local: WorldPosition, frame?: Frame): WorldPosition {
    const origin = frame?.worldPosition ?? { x: 0, y: 0 };
    const position = rotate(local, frame?.worldRotation);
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
  const documentId = reference(row, "document");
  const parameters = row.props.parameters as JsonObject | null | undefined;
  return {
    ...placement,
    kind: requiredReference(row, "kind"),
    ...(resourceId !== undefined ? { resourceId } : {}),
    ...(parameters !== undefined && parameters !== null ? { parameters } : {}),
    ...(componentId === undefined ? {} : { componentId }),
    ...(drawingId === undefined ? {} : { drawingId }),
    ...(owner === undefined ? {} : { owner }),
    ...(documentId === undefined ? {} : { documentId }),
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

  readonly resourceEntries = new Map<string, WorldResource>();

  readonly documents = new Map<string, WorldDocumentRef>();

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
    const uri = requiredReference(row, "uri");
    this.resources.set(row.id, uri);
    const revision = reference(row, "revision");
    if (revision !== undefined) {
      this.resourceRevisions.set(row.id, revision);
    }
    this.resourceEntries.set(row.id, resourceOf(row));
  }

  /** Root-level declarations without placement; false for any other tag. */
  private addLeaf(row: TableNode): boolean {
    switch (row.tag) {
      case "resource":
        this.addResource(row);
        return true;
      case "document":
        this.documents.set(row.id, documentOf(row));
        return true;
      case "component":
        this.components.set(row.id, componentOf(row));
        return true;
      default:
        return false;
    }
  }

  private addOther(row: TableNode): void {
    if (this.addLeaf(row)) {
      return;
    }
    if (row.tag === "view") {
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
  const { entities, resources, resourceRevisions, resourceEntries, documents, components } = rows;
  const { cameras, views, drawings, opaque } = rows;
  return {
    entities,
    resources,
    resourceRevisions,
    resourceEntries,
    documents,
    components,
    cameras,
    views,
    drawings,
    opaque,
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
