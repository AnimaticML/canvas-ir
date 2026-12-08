import {
  applyWorldChanges,
  checkComponentWrites,
  moveCamera,
  moveEntity,
  openWorldJson,
  openWorldSource,
  projectWorld,
  setViewCamera,
  worldToJson,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
import { ChangeBuilder, DiagnosticError, invertChanges } from "ml-collab-codec";
import type { Change, Result, Table } from "ml-collab-codec";

function unwrap<T>(result: Result<T>): T {
  if (!result.ok) {
    throw new DiagnosticError(result.diagnostics);
  }
  return result.value;
}

export class AuthoringDocument {
  private table: Table;

  private snapshot: WorldSnapshot;

  private changeNumber = 0;

  private sequence = 0;

  private readonly history: (readonly Change[])[] = [];

  /**
   * `catalog` lists the component declarations this host installed. Edits to
   * the parameters or pin of a component it cannot read are refused; the
   * rest of the world stays editable.
   */
  constructor(
    source: string,
    private readonly catalog: readonly ComponentDeclaration[] = [],
  ) {
    this.table = unwrap(openWorldSource(source));
    this.snapshot = unwrap(projectWorld(this.table));
  }

  get world() {
    return this.snapshot;
  }

  get revision() {
    return this.changeNumber;
  }

  get canUndo(): boolean {
    return this.history.length > 0;
  }

  save() {
    return worldToJson(this.table);
  }

  exportSource(): string {
    return worldToSource(this.table);
  }

  reopen(saved: unknown): void {
    this.replace(unwrap(openWorldJson(saved)), false);
    this.history.length = 0;
  }

  move(entityId: string, position: WorldPosition): void {
    this.edit((builder) => {
      moveEntity(builder, entityId, position);
    });
  }

  moveCamera(cameraId: string, position: WorldPosition): void {
    this.edit((builder) => {
      moveCamera(builder, cameraId, position);
    });
  }

  camera(viewId: string, cameraId?: string): void {
    this.edit((builder) => {
      setViewCamera(builder, viewId, cameraId);
    });
  }

  /** One undoable transaction of any World edits, such as a component action. */
  change(write: (builder: ChangeBuilder, world: WorldSnapshot) => void): void {
    this.edit((builder) => {
      write(builder, this.snapshot);
    });
  }

  undo(): void {
    const last = this.history.at(-1);
    if (last) {
      this.replace(applyWorldChanges(this.table, invertChanges(last)));
      this.history.pop();
    }
  }

  private replace(next: Table, guard = true): void {
    const projected = unwrap(projectWorld(next));
    if (guard) {
      checkComponentWrites(this.snapshot, projected, this.catalog);
    }
    this.table = next;
    this.snapshot = projected;
    this.changeNumber += 1;
  }

  private edit(write: (builder: ChangeBuilder) => void): void {
    const builder = new ChangeBuilder(this.table, {
      replica: "world-example",
      seq: ++this.sequence,
    });
    write(builder);
    if (!builder.changes.length) {
      return;
    }
    this.replace(applyWorldChanges(this.table, builder.changes));
    this.history.push(builder.changes);
  }
}
