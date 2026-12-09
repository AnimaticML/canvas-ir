import { parseDocument, Scene } from "canvas-ir";
import type { Group, IRDocument, Point } from "canvas-ir";
import type { Board } from "@canvas-ir/toolkit";
import type { readBoardComponent } from "./board-layout";
import type { MorphWidget } from "./board-widgets";
import type { BoardWorks } from "./board-works";
import type { BoardSamples } from "./board-samples";
import { drawingRoot, tagAuthoredDrawing } from "./drawing-root";
import type { TextFlow } from "../text-flow";

type DrawingBoard = Pick<
  Board,
  "scene" | "documentOf" | "exists" | "moveBy" | "remove" | "adoptConnectors" | "render"
>;

function isDrawing(group: Group | undefined): group is Group {
  return group !== undefined && group.parent === undefined && group.meta?.source === "drawn";
}

function stageDrawing(data: unknown): { id: string; drawing: IRDocument } {
  const drawing = parseDocument(data);
  const root = drawingRoot(drawing);
  const staged = new Scene({ version: 1, ops: [] });
  staged.replaceGroup(root.id, tagAuthoredDrawing(drawing, root));
  return { id: root.id, drawing: staged.document };
}

/** Operations on the same authored groups the drawing tools commit on the board. */
export class BoardDrawings {
  constructor(
    private readonly board: DrawingBoard,
    private readonly commit: () => void,
  ) {}

  list(): string[] {
    return (this.board.scene.document.groups ?? []).filter(isDrawing).map(({ id }) => id);
  }

  read(id: string): IRDocument | undefined {
    return this.has(id) ? structuredClone(this.board.documentOf(id)) : undefined;
  }

  restore(data: IRDocument): void {
    const drawing = parseDocument(data);
    const root = drawingRoot(drawing);
    if (!this.board.exists(root.id)) {
      this.board.scene.replaceGroup(root.id, tagAuthoredDrawing(drawing, root));
    }
  }

  add(data: unknown): string {
    const { id, drawing } = stageDrawing(data);
    const ids = [...(drawing.groups ?? []), ...drawing.ops];
    if (ids.some((entry) => this.board.exists(entry.id))) {
      throw new Error(`Drawing ${id} conflicts with an existing board item`);
    }
    this.board.scene.replaceGroup(id, drawing);
    this.board.adoptConnectors();
    this.board.render();
    this.commit();
    return id;
  }

  move(id: string, { x, y }: Point): boolean {
    const bounds = this.has(id) ? this.board.scene.bounds(id, "geometry") : null;
    if (!bounds) {
      return false;
    }
    const dx = x - bounds.x;
    const dy = y - bounds.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return false;
    }
    this.board.moveBy([id], dx, dy);
    this.commit();
    return true;
  }

  remove(id: string): boolean {
    if (!this.has(id)) {
      return false;
    }
    this.board.remove([id]);
    return true;
  }

  private has(id: string): boolean {
    return isDrawing(this.board.scene.getGroup(id));
  }
}

declare global {
  interface Window {
    readonly playgroundWorld?: BoardDrawings & {
      readComponent(id: string): ReturnType<typeof readBoardComponent>;
      setMorphBlend(blend: number, id?: string): void;
      setTextFlow(settings: TextFlow): void;
      addMorphWidget(widget: Omit<MorphWidget, "component">): string;
      removeWidget(id: string): boolean;
      listSamples: BoardSamples["list"];
      addSample: BoardSamples["add"];
      setSampleText: BoardSamples["setText"];
      setChartVisits: BoardSamples["setVisits"];
      setChartVisit: BoardSamples["setVisit"];
      moveSample: BoardSamples["move"];
      removeSample: BoardSamples["remove"];
      addWork: BoardWorks["add"];
      /** The physics sandbox's pieces as a World file, when it is open. */
      saveSandbox(): string | undefined;
      /** Opens the physics sandbox with the pieces of a World file. */
      openSandbox(source: string): void;
    };
  }
}
