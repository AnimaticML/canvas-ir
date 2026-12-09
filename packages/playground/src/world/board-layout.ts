import type { IRDocument } from "canvas-ir";
import { openWorldSource, projectWorld, worldToJson } from "@canvas-ir/world-document";
import type { WorldSnapshot } from "@canvas-ir/world-document";
import { validateSample } from "./sample-instance";
import type { SampleInstance } from "./sample-instance";
import { drawingId, validateDrawingIds, validateWidgetDrawingIds } from "./drawing-root";
import { outsideProfile, restoreEntry } from "./board-restore";
import { BOARD_COMPONENTS, isBoardPin } from "./board-components";
import { readTyped } from "./board-typed";
import { componentStatus } from "@canvas-ir/world-document";
import type { ComponentStatus, WorldEntity } from "@canvas-ir/world-document";

export { listSampleComponents } from "./sample-instance";

export { saveBoardLayout } from "./board-source";

import { BOARD_PROFILE, BOARD_PROFILE_V1, PLAYGROUND_BOARD_ID, emptyLayout } from "./board-state";
import type { Layout, PreservedBoard, WorldNode } from "./board-state";

export {
  emptyLayout,
  materializeBoard,
  readBoardComponent,
  readLegacyLayout,
  writeMorphBlend,
  writeTextFlow,
  writeSampleText,
  writeChartVisits,
  writeChartVisit,
  writeChartVisitEdits,
  listBoardSamples,
  removeBoardSample,
  writeSamplePosition,
} from "./board-state";

export type { Layout } from "./board-state";

/** Add a component reference to the authored board without mounting it. */
export function addBoardSample(layout: Layout, input: SampleInstance): string {
  const instance = validateSample(input);
  const { id } = instance;
  if (Object.hasOwn(layout.samples, id)) {
    throw new Error(`The board already has a sample with ID ${id}`);
  }
  if (layout.drawings?.some((drawing) => drawingId(drawing) === id)) {
    throw new Error(`Drawing and sample share ID ${id}`);
  }
  layout.samples[id] = instance;
  return id;
}

/** Something in an opened file that the board keeps but does not show. */
export interface BoardNote {
  readonly id?: string;
  readonly tag: string;
  readonly reason: string;
}

export interface OpenedBoard {
  readonly layout: Layout;
  /** Content outside the board profile: kept, written back on save, not shown. */
  readonly notes: readonly BoardNote[];
}

function openWorld(source: string) {
  const table = openWorldSource(source);
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  const world = projectWorld(table.value);
  if (!world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  if (world.value.space !== "2d") {
    throw new Error(`Expected a 2D board; ${world.value.id} is a 3D World`);
  }
  return { table: table.value, world: world.value };
}

class BoardReader {
  readonly layout = emptyLayout();

  readonly notes: BoardNote[] = [];

  readonly preserved: PreservedBoard = { nodes: [] };

  private readonly statuses: ReadonlyMap<string, ComponentStatus>;

  constructor(private readonly world: WorldSnapshot) {
    this.statuses = componentStatus(world, BOARD_COMPONENTS);
    if (world.id !== PLAYGROUND_BOARD_ID) {
      this.preserved.rootId = world.id;
    }
  }

  readRoot(): void {
    const { profile, units, y } = this.world;
    if (profile !== undefined && profile !== BOARD_PROFILE && profile !== BOARD_PROFILE_V1) {
      this.notes.push({ tag: "world", reason: `profile ${profile} is read as ${BOARD_PROFILE}` });
    }
    if (units === "m" || y === "up") {
      this.notes.push({ tag: "world", reason: "coordinates are read as pixels with y down" });
    }
    for (const [key, value] of Object.entries(this.world.parameters ?? {})) {
      this.readParameter(key, value);
    }
  }

  private readParameter(key: string, value: unknown): void {
    if (key === "inventory" || key === "drawings") {
      this.readFlag(key, value);
    } else if (key === "removed") {
      this.readRemoved(value);
    } else {
      (this.preserved.parameters ??= {})[key] = value;
      this.notes.push({ tag: "world", reason: `the board does not read the ${key} parameter` });
    }
  }

  private readFlag(key: "inventory" | "drawings", value: unknown): void {
    if (value !== true) {
      throw new Error(`Invalid board parameter ${key}`);
    }
    if (key === "inventory") {
      this.layout.inventory = true;
    } else {
      this.layout.drawings ??= [];
    }
  }

  private readRemoved(value: unknown): void {
    if (!Array.isArray(value) || !value.every((name) => typeof name === "string")) {
      throw new Error("Invalid board parameter removed");
    }
    this.layout.removed.push(...value);
  }

  readNode(node: WorldNode): void {
    // The board writes the pins of the components it saves again.
    if (node.tag === "component" && isBoardPin(node)) {
      return;
    }
    const reason = this.read(node);
    if (reason !== undefined) {
      this.preserved.nodes.push(node);
      this.notes.push({ ...(node.id === undefined ? {} : { id: node.id }), tag: node.tag, reason });
    }
  }

  private read(node: WorldNode): string | undefined {
    const entity = node.tag === "entity" ? this.world.entities.get(node.id ?? "") : undefined;
    if (!entity) {
      return `<${node.tag}> is not a board element`;
    }
    const drawing = this.drawingOf(entity);
    const read =
      entity.componentId === undefined ? { entity, drawing } : this.typed(entity, drawing);
    if (typeof read === "string") {
      return read;
    }
    const reason = outsideProfile(read.entity, node);
    if (reason === undefined) {
      restoreEntry(this.layout, read.entity, read.drawing);
    }
    return reason;
  }

  private drawingOf({ drawingId }: WorldEntity): IRDocument | undefined {
    return drawingId === undefined ? undefined : this.world.drawings.get(drawingId)?.document;
  }

  /** A profile 2 element, read when its pinned component is installed and its data is valid. */
  private typed(entity: WorldEntity, drawing?: IRDocument) {
    const status = this.statuses.get(entity.id);
    if (status?.state === "invalid") {
      return `its ${status.pin.name} data is invalid: ${status.problems.join("; ")}`;
    }
    if (status && status.state !== "supported") {
      return status.reason;
    }
    return readTyped(entity, status?.pin.name, drawing);
  }

  finish(): OpenedBoard {
    const { layout, preserved } = this;
    validateDrawingIds(layout.drawings ?? [], [
      ...Object.keys(layout.samples),
      ...Object.keys(layout.works),
    ]);
    validateWidgetDrawingIds(layout.drawings ?? [], Object.keys(layout.widgets));
    if (preserved.rootId !== undefined || preserved.parameters || preserved.nodes.length) {
      layout.preserved = preserved;
    }
    return { layout, notes: this.notes };
  }
}

function isNode(item: unknown): item is WorldNode {
  return typeof item === "object" && item !== null;
}

/**
 * Open any 2D World file as a board. Content of the board profile is read;
 * anything else is kept as it is, reported in `notes` and written back on
 * save. A 3D World or invalid board content is refused.
 */
export function openBoard(source: string): OpenedBoard {
  const { table, world } = openWorld(source);
  const reader = new BoardReader(world);
  reader.readRoot();
  for (const node of (worldToJson(table).root.content ?? []).filter(isNode)) {
    reader.readNode(node as WorldNode);
  }
  return reader.finish();
}

export function openBoardLayout(source: string): Layout {
  return openBoard(source).layout;
}
