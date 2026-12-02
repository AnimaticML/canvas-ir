import {
  applyWorldChanges,
  moveCamera,
  moveEntity,
  openWorldJson,
  openWorldSource,
  projectWorld,
  setViewCamera,
  worldToJson,
  worldToSource,
} from "@canvas-ir/world-document";
import type { WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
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

  constructor(source: string) {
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
    this.replace(unwrap(openWorldJson(saved)));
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

  undo(): void {
    const last = this.history.at(-1);
    if (last) {
      this.replace(applyWorldChanges(this.table, invertChanges(last)));
      this.history.pop();
    }
  }

  private replace(next: Table): void {
    const projected = unwrap(projectWorld(next));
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
