import { IDENTITY, toSVG, transformOp } from "canvas-ir";
import type { IRDocument, Point, Rect, Scene, SvgOptions } from "canvas-ir";

export type ObjectSource =
  | { readonly kind: "authored"; readonly documentId: string; readonly objectId: string }
  | { readonly kind: "programmatic"; readonly objectId: string };

export interface ObservedObject {
  readonly runtimeId: string;
  readonly source: ObjectSource;
}

export interface ObservationState {
  readonly instanceId: string;
  readonly occurrenceId: string;
  readonly coordinateSpace: string;
  readonly clocks: readonly {
    readonly instanceId?: string;
    readonly clockId: string;
    readonly seconds: number;
  }[];
  /** Advance the revision for host changes not reported by Scene.onChange. */
  readonly revision: string | number;
}

export interface TemporaryView {
  readonly id: string;
  /** A crop in scene coordinates, at one SVG pixel per scene unit. */
  readonly rect: Rect;
}

export type SceneQuery =
  | { readonly kind: "pick"; readonly viewId: string; readonly point: Point }
  | { readonly kind: "bounds"; readonly runtimeId: string };

export type SceneAnswer =
  | {
      readonly kind: "pick";
      readonly viewId: string;
      readonly scenePoint: Point;
      readonly object: ObservedObject | null;
    }
  | {
      readonly kind: "bounds";
      readonly bounds: Rect | null;
      readonly object: ObservedObject | null;
    };

export interface ObservationRequest {
  readonly views: readonly TemporaryView[];
  readonly queries: readonly SceneQuery[];
  readonly stateToken?: string;
}

export interface ViewCapture {
  readonly id: string;
  readonly rect: Rect;
  readonly svg: string;
}

export type CaptureCoverage = "canvas-ir-svg" | "partial";

export type Observation =
  | {
      readonly status: "ready";
      readonly state: ObservationState;
      readonly stateToken: string;
      readonly coverage: CaptureCoverage;
      readonly views: readonly ViewCapture[];
      readonly answers: readonly SceneAnswer[];
    }
  | { readonly status: "pending"; readonly reason: string }
  | { readonly status: "stale"; readonly latestStateToken: string | null }
  | {
      readonly status: "unsupported";
      readonly capability: "historical-state" | "isolated-probe";
      readonly latestStateToken?: string;
    };

export interface SceneObserverOptions {
  readonly readState: () => ObservationState | null;
  readonly sources?: ReadonlyMap<string, ObjectSource>;
  /** Renders detached scene ops with Canvas IR's SVG renderer or an equivalent adapter. */
  readonly render?: (document: IRDocument, options: SvgOptions) => string | Promise<string>;
}

export const sceneObservationCapabilities = {
  queries: {
    pick: ["temporary view id", "view-local point"],
    bounds: ["runtime id"],
  },
  capture: "svg",
  historical: false,
  isolatedProbe: false,
} as const;

let nextObserver = 0;

function crop(document: IRDocument, view: TemporaryView): IRDocument {
  const { x, y } = view.rect;
  if (x === 0 && y === 0) {
    return document;
  }
  const translation = { ...IDENTITY, e: -x, f: -y };
  return { ...document, ops: document.ops.map((op) => transformOp(op, translation)) };
}

function captureViews(requested: readonly TemporaryView[]): ReadonlyMap<string, TemporaryView> {
  const views = new Map<string, TemporaryView>();
  for (const view of requested) {
    const { x, y, width, height } = view.rect;
    if (!view.id || views.has(view.id)) {
      throw new Error(`Invalid or duplicate temporary view "${view.id}"`);
    }
    if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
      throw new RangeError("Temporary views require a finite rectangle with positive size");
    }
    views.set(view.id, { id: view.id, rect: { x, y, width, height } });
  }
  return views;
}

function coverageOf(document: IRDocument): CaptureCoverage {
  return document.ops.some(
    (op) =>
      op.kind === "embed" ||
      (op.kind !== "clear" && op.compositing.globalCompositeOperation !== "source-over"),
  )
    ? "partial"
    : "canvas-ir-svg";
}

function captureValue(capture: PromiseSettledResult<ViewCapture>): ViewCapture {
  if (capture.status === "rejected") {
    throw capture.reason;
  }
  return capture.value;
}

export class SceneObserver {
  private readonly id = ++nextObserver;

  private revision = 0;

  private disposed = false;

  private readonly stop: () => void;

  private readonly sources: ReadonlyMap<string, ObjectSource>;

  constructor(
    private readonly scene: Scene,
    private readonly options: SceneObserverOptions,
  ) {
    this.sources = structuredClone(new Map(options.sources));
    this.stop = scene.onChange(() => {
      this.revision += 1;
    });
  }

  private context(): { readonly state: ObservationState; readonly token: string } | null {
    const state = this.disposed ? null : this.options.readState();
    if (!state) {
      return null;
    }
    const snapshot = structuredClone(state);
    return { state: snapshot, token: JSON.stringify([this.id, this.revision, snapshot]) };
  }

  private object(runtimeId: string, groups: readonly string[] = []): ObservedObject {
    const source = this.sources.get(runtimeId) ??
      groups
        .map((groupId) => this.sources.get(groupId))
        .find((identity) => identity !== undefined) ?? {
        kind: "programmatic",
        objectId: runtimeId,
      };
    return { runtimeId, source: { ...source } };
  }

  private bounds(runtimeId: string): SceneAnswer {
    const exists = this.scene.get(runtimeId) || this.scene.getGroup(runtimeId);
    return {
      kind: "bounds",
      bounds: this.scene.bounds(runtimeId),
      object: exists ? this.object(runtimeId, this.scene.groupChain(runtimeId)) : null,
    };
  }

  private pick(query: Extract<SceneQuery, { kind: "pick" }>, view: TemporaryView): SceneAnswer {
    const { x, y } = query.point;
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new RangeError("Pick coordinates must be finite");
    }
    const scenePoint = { x: x + view.rect.x, y: y + view.rect.y };
    const inside = x >= 0 && y >= 0 && x < view.rect.width && y < view.rect.height;
    const hit = inside ? this.scene.hitTest(scenePoint)[0] : undefined;
    return {
      kind: "pick",
      viewId: query.viewId,
      scenePoint,
      object: hit ? this.object(hit.id, hit.groups) : null,
    };
  }

  private answer(query: SceneQuery, views: ReadonlyMap<string, TemporaryView>): SceneAnswer {
    if (query.kind === "bounds") {
      return this.bounds(query.runtimeId);
    }
    const view = views.get(query.viewId);
    if (!view) {
      throw new Error(`Unknown temporary view "${query.viewId}"`);
    }
    return this.pick(query, view);
  }

  async capture(request: ObservationRequest): Promise<Observation> {
    const context = this.context();
    if (!context) {
      return this.pending();
    }
    if (request.stateToken !== undefined && request.stateToken !== context.token) {
      return {
        status: "unsupported",
        capability: "historical-state",
        latestStateToken: context.token,
      };
    }
    const views = captureViews(request.views);
    const answers = request.queries.map((query) => this.answer(query, views));
    const document = structuredClone(this.scene.document);
    const captures = await this.renderViews(document, [...views.values()]);
    const current = this.context();
    if (current?.token !== context.token) {
      return { status: "stale", latestStateToken: current?.token ?? null };
    }
    return {
      status: "ready",
      state: context.state,
      stateToken: context.token,
      coverage: coverageOf(document),
      views: captures.map(captureValue),
      answers,
    };
  }

  private pending(): Observation {
    return {
      status: "pending",
      reason: this.disposed ? "Observer is disposed" : "Scene state is unavailable",
    };
  }

  private renderViews(document: IRDocument, views: readonly TemporaryView[]) {
    const render = this.options.render ?? toSVG;
    return Promise.allSettled(
      views.map(async (view) => {
        const { width, height } = view.rect;
        return {
          ...view,
          svg: await render(crop(structuredClone(document), view), { width, height }),
        };
      }),
    );
  }

  isolatedProbe(): Observation {
    return { status: "unsupported", capability: "isolated-probe" };
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.stop();
  }
}
