import { RecordingContext, Scene } from "canvas-ir";
import type { Point } from "canvas-ir";
import type { Board } from "@canvas-ir/toolkit";
import { samples } from "../samples";
import { recordSvgSample } from "../svg-sample";
import type { Layout } from "./board-layout";
import { validateSample } from "./sample-instance";
import type { SampleInstance } from "./sample-instance";

type SampleBoard = Pick<Board, "scene" | "exists" | "moveBy" | "remove" | "render">;

async function prepare({ id, component, position }: SampleInstance) {
  const definition = samples.find(({ name }) => name === component);
  if (!definition || !("svg" in definition)) {
    throw new Error(`Missing SVG definition for ${component}`);
  }
  const recorder = new RecordingContext();
  recorder.beginGroup({ id, meta: { source: component } });
  await recordSvgSample(recorder, definition);
  recorder.endGroup();
  const staged = new Scene({ version: 1, ops: [] });
  staged.replaceGroup(id, recorder.getDocument());
  const bounds = staged.bounds(id);
  if (!bounds) {
    throw new Error(`Sample ${component} has no bounds`);
  }
  return { drawing: staged.document, dx: position.x - bounds.x, dy: position.y - bounds.y };
}

export class BoardSamples {
  constructor(
    private readonly board: SampleBoard,
    private readonly layout: Layout,
    private readonly commit: () => void,
  ) {}

  list(): string[] {
    return Object.keys(this.layout.samples);
  }

  async restore(): Promise<void> {
    for (const instance of Object.values(this.layout.samples)) {
      await this.mount(instance);
    }
  }

  async add(input: SampleInstance): Promise<string> {
    const instance = validateSample(input);
    await this.mount(instance);
    this.layout.samples[instance.id] = instance;
    this.commit();
    return instance.id;
  }

  move(id: string, position: Point): boolean {
    const instance = this.layout.samples[id];
    const bounds = instance && this.board.scene.bounds(id);
    if (!bounds) {
      return false;
    }
    const dx = position.x - bounds.x;
    const dy = position.y - bounds.y;
    if (!Number.isFinite(dx) || !Number.isFinite(dy)) {
      return false;
    }
    this.board.moveBy([id], dx, dy);
    this.commit();
    return true;
  }

  remove(id: string): boolean {
    if (!Object.hasOwn(this.layout.samples, id)) {
      return false;
    }
    this.board.remove([id]);
    return true;
  }

  sync(): void {
    const surviving = Object.values(this.layout.samples).flatMap((instance) => {
      const bounds = this.board.scene.bounds(instance.id);
      return bounds
        ? [[instance.id, { ...instance, position: { x: bounds.x, y: bounds.y } }] as const]
        : [];
    });
    this.layout.samples = Object.fromEntries(surviving);
  }

  private async mount(instance: SampleInstance): Promise<void> {
    const { id } = instance;
    const { drawing, dx, dy } = await prepare(instance);
    const collision = [...(drawing.groups ?? []), ...drawing.ops].find((entry) =>
      this.board.exists(entry.id),
    );
    if (collision) {
      throw new Error(`The board already has an object with ID ${collision.id}`);
    }
    this.board.scene.replaceGroup(id, drawing);
    this.board.moveBy([id], dx, dy);
    this.board.render();
  }
}
