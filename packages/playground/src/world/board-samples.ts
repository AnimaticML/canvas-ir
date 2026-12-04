import { LiveText } from "@canvas-ir/text";
import { groupMemberId, RecordingContext, Scene } from "canvas-ir";
import type { Point } from "canvas-ir";
import type { Board } from "@canvas-ir/toolkit";
import { chartJs, d3Chart, mountChart, recordChartJs } from "../charts";
import { embedSample } from "../embeds";
import { CIRCLE_SAMPLE, TEXT_BLOCK_SAMPLE } from "../sample";
import type { ControlHooks, LiveSpec, Sample } from "../sample";
import { recordCircle, samples, shapesSample, textBlock } from "../samples";
import { recordSvgSample } from "../svg-sample";
import { addBoardSample } from "./board-layout";
import type { Layout } from "./board-layout";
import { validateSample } from "./sample-instance";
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
  text?: string,
): Promise<RecordedSample> {
  if (definition === chartJs) {
    return { chart: recordChartJs(recorder) };
  }
  if (definition.name === CIRCLE_SAMPLE) {
    return { text: recordCircle(recorder, text).live };
  }
  const drawn = [d3Chart, embedSample, shapesSample].find((sample) => sample === definition);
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

function layOutText(scene: Scene, root: string, text: readonly LiveSpec[]): void {
  for (const spec of text) {
    new LiveText(scene, {
      ...spec,
      id: groupMemberId(root, spec.id),
      parent: groupMemberId(root, spec.parent),
    }).update();
  }
}

async function prepare(
  { id, component, position, text: authoredText }: SampleInstance,
  openLink: OpenLink,
) {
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
  const { chart, text = [] } = note ? {} : await record(recorder, definition, authoredText);
  note?.draw(recorder, note.state, {
    hovered: false,
    focused: false,
    pressed: false,
    hoveredParts: [],
  });
  recorder.endGroup();
  const staged = new Scene({ version: 1, ops: [] });
  staged.replaceGroup(id, recorder.getDocument());
  layOutText(staged, id, text);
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
      return bounds
        ? [[instance.id, { ...instance, position: { x: bounds.x, y: bounds.y } }] as const]
        : [];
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
