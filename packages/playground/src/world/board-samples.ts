import { LiveText } from "@canvas-ir/text";
import { groupMemberId, RecordingContext, Scene } from "canvas-ir";
import type { Point } from "canvas-ir";
import type { Board } from "@canvas-ir/toolkit";
import { chartJs, mountChart, recordChartJs, recordD3Chart } from "../charts";
import { embedSample } from "../embeds";
import { CIRCLE_SAMPLE, D3_SAMPLE, TEXT_BLOCK_SAMPLE } from "../sample";
import type { ControlHooks, LiveSpec, Sample } from "../sample";
import { recordCircle, samples, shapesSample, textBlock } from "../samples";
import { recordSvgSample } from "../svg-sample";
import { addBoardSample } from "./board-layout";
import type { Layout } from "./board-layout";
import { sampleForEdit } from "./board-state";
import { validateSample, withChartVisit, withChartVisits, withSampleText } from "./sample-instance";
import type { ChartVisitEdit } from "../chart-data";
import type { SampleInstance } from "./sample-instance";

type SampleBoard = Pick<Board, "scene" | "components" | "exists" | "moveBy" | "remove" | "render">;

type OpenLink = ControlHooks["openLink"];

interface RecordedSample {
  chart?: ReturnType<typeof recordChartJs>;
  text?: readonly LiveSpec[];
}

async function record(
  recorder: RecordingContext,
  definition: Sample,
  instance: SampleInstance,
): Promise<RecordedSample> {
  if (definition === chartJs) {
    return { chart: recordChartJs(recorder) };
  }
  if (definition.name === CIRCLE_SAMPLE) {
    return { text: recordCircle(recorder, instance.text).live };
  }
  if (definition.name === D3_SAMPLE) {
    recordD3Chart(recorder, instance.visits);
    return {};
  }
  const drawn = [embedSample, shapesSample].find((sample) => sample === definition);
  if (drawn) {
    drawn.draw(recorder);
    return {};
  }
  if (!("svg" in definition)) {
    throw new Error(`Unsupported sample component ${definition.name}`);
  }
  await recordSvgSample(recorder, definition);
  return {};
}

function layOutText(scene: Scene, root: string, text: readonly LiveSpec[]): boolean {
  const layouts = text.map((spec) =>
    new LiveText(scene, {
      ...spec,
      id: groupMemberId(root, spec.id),
      parent: groupMemberId(root, spec.parent),
    }).update(),
  );
  return layouts.some(({ overflow }) => overflow);
}

function stageDrawing(root: string, recorder: RecordingContext, text: readonly LiveSpec[]): Scene {
  const staged = new Scene({ version: 1, ops: [] });
  staged.replaceGroup(root, recorder.getDocument());
  if (layOutText(staged, root, text)) {
    markOverflow(staged, root);
  }
  return staged;
}

function markOverflow(scene: Scene, root: string): void {
  const bounds = scene.bounds(root, "geometry");
  if (!bounds) {
    return;
  }
  const id = groupMemberId(root, "text-overflow");
  const recorder = new RecordingContext();
  recorder.beginGroup({
    id,
    meta: { role: "status", label: "Circle text is clipped. Shorten the text to show it all." },
  });
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height + 5;
  recorder.fillStyle = "#9a3412";
  recorder.font = "600 14px sans-serif";
  recorder.textAlign = "center";
  recorder.textBaseline = "top";
  recorder.fillText("Text clipped", x, y);
  recorder.endGroup();
  scene.replaceGroup(id, recorder.getDocument(), { parent: root });
}

async function prepare(instance: SampleInstance, openLink: OpenLink) {
  const { id, component, position } = instance;
  const definition = samples.find(({ name }) => name === component);
  if (!definition) {
    throw new Error(`Missing sample definition for ${component}`);
  }
  const recorder = new RecordingContext();
  const meta =
    "svg" in definition
      ? { source: component, role: "img", label: component }
      : { source: component };
  recorder.beginGroup({ id, meta });
  const note = component === TEXT_BLOCK_SAMPLE ? textBlock(id, openLink) : undefined;
  const { chart, text = [] } = note ? {} : await record(recorder, definition, instance);
  note?.draw(recorder, note.state, {
    hovered: false,
    focused: false,
    pressed: false,
    hoveredParts: [],
  });
  recorder.endGroup();
  const staged = stageDrawing(id, recorder, text);
  const bounds = staged.bounds(id);
  if (!bounds) {
    throw new Error(`Sample ${component} has no bounds`);
  }
  return {
    drawing: staged.document,
    dx: position.x - bounds.x,
    dy: position.y - bounds.y,
    chart,
    note,
  };
}

type PreparedSample = Awaited<ReturnType<typeof prepare>>;

export class BoardSamples {
  constructor(
    private readonly board: SampleBoard,
    private readonly layout: Layout,
    private readonly host: { commit: () => void; openLink: OpenLink },
  ) {}

  list(): string[] {
    return Object.keys(this.layout.samples);
  }

  async restore(): Promise<void> {
    for (const instance of Object.values(this.layout.samples)) {
      await this.install(instance, false);
    }
  }

  async add(input: SampleInstance): Promise<string> {
    const instance = validateSample(input);
    await this.install(instance, true);
    this.host.commit();
    return instance.id;
  }

  async setText(id: string, text?: string): Promise<void> {
    await this.edit(id, (current) => withSampleText(current, text));
  }

  async setVisits(id: string, visits?: readonly number[]): Promise<void> {
    await this.edit(id, (current) => withChartVisits(current, visits));
  }

  async setVisit(id: string, edit: ChartVisitEdit): Promise<void> {
    await this.edit(id, (current) => withChartVisit(current, edit));
  }

  private async edit(
    id: string,
    update: (sample: SampleInstance) => SampleInstance,
  ): Promise<void> {
    const current = sampleForEdit(this.layout, id);
    if (!this.board.scene.getGroup(id)) {
      throw new Error(`The board has no sample with ID ${id}`);
    }
    const next = update(current);
    const prepared = await prepare(next, this.host.openLink);
    if (this.layout.samples[id] !== current || !this.board.scene.getGroup(id)) {
      throw new Error(`Sample ${id} changed before its edit could be saved`);
    }
    this.board.scene.replaceGroup(id, prepared.drawing);
    this.layout.samples[id] = next;
    this.move(id, current.position);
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
    this.host.commit();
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
      if (!bounds) {
        return [];
      }
      const { x, y } = bounds;
      const saved = instance.position;
      const current =
        saved.x === x && saved.y === y ? instance : { ...instance, position: { x, y } };
      return [[instance.id, current] as const];
    });
    this.layout.samples = Object.fromEntries(surviving);
  }

  private checkCollision({ drawing }: PreparedSample): void {
    const collision = [...(drawing.groups ?? []), ...drawing.ops].find((entry) =>
      this.board.exists(entry.id),
    );
    if (collision) {
      throw new Error(`The board already has an object with ID ${collision.id}`);
    }
  }

  private async install(instance: SampleInstance, author: boolean): Promise<void> {
    const { id } = instance;
    const prepared = await prepare(instance, this.host.openLink);
    try {
      this.checkCollision(prepared);
      if (author) {
        addBoardSample(this.layout, instance);
      }
      this.mount(id, prepared);
    } catch (error) {
      prepared.chart?.chart.destroy();
      throw error;
    }
  }

  private mount(id: string, { drawing, dx, dy, chart, note }: PreparedSample): void {
    if (note) {
      this.board.components.mount(note);
    } else {
      this.board.scene.replaceGroup(id, drawing);
    }
    this.board.moveBy([id], dx, dy);
    if (chart) {
      mountChart(`${id}/${chart.id}`, chart);
    }
    this.board.render();
  }
}
