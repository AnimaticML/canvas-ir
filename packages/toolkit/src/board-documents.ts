// A board's scene: as documents to keep, a thing on it described for an inspector, drawings recorded into it, and
// the boxes of what is on it.
import { RecordingContext, Scene } from "canvas-ir";
import type {
  Components,
  IRDocument,
  JsonValue,
  Point,
  RecordingContextOptions,
  Rect,
} from "canvas-ir";
import type { BoardHooks } from "./board-types";
import { nth } from "./nth";
import { union } from "./rects";

/** The ids of a group and every group inside it. */
const groupsInside = (scene: Scene, id: string): Set<string> => {
  const all = scene.document.groups ?? [];
  const inside = new Set([id]);
  let grew = true;
  while (grew) {
    const more = all.filter(
      (group) => group.parent !== undefined && inside.has(group.parent) && !inside.has(group.id),
    );
    more.forEach((group) => inside.add(group.id));
    grew = more.length > 0;
  }
  return inside;
};

/** A group as a document of its own: the group, the groups inside it and their ops, to keep or load again. */
export const documentOf = (scene: Scene, id: string): IRDocument => {
  const inside = groupsInside(scene, id);
  return {
    version: 1,
    groups: (scene.document.groups ?? []).filter((group) => inside.has(group.id)),
    ops: scene.document.ops.filter((op) => op.group !== undefined && inside.has(op.group)),
  };
};

/** The scene's outermost groups, each as a document of its own. */
export const documentsOf = (scene: Scene): IRDocument[] =>
  (scene.document.groups ?? [])
    .filter((group) => group.parent === undefined)
    .map((group) => documentOf(scene, group.id));

/** A new scene of these documents, as `documentsOf` gave them. */
export const sceneOf = (documents: readonly IRDocument[]): Scene => {
  const scene = new Scene({ version: 1, ops: [] });
  for (const doc of documents) {
    const root = doc.groups?.find((group) => group.parent === undefined);
    if (root) {
      scene.replaceGroup(root.id, doc);
    }
  }
  return scene;
};

/** What a group or op is: a group's meta and op count, an op's kind and text. Null when it isn't in the scene. */
const kindOf = (scene: Scene, id: string): string[] | null => {
  const group = scene.getGroup(id);
  if (group) {
    const meta = group.meta ? [`meta ${JSON.stringify(group.meta)}`] : [];
    return [`group ${id}`, ...meta, `${String(scene.groupOps(id).length)} ops`];
  }
  const op = scene.get(id);
  if (!op) {
    return null;
  }
  return [`${op.kind} op ${id}`, ...(op.kind === "text" ? [`"${op.text}"`] : [])];
};

/** What a thing on the board is, for an inspector: its kind, meta, op count, parents and bounds. */
export const describe = (scene: Scene, id: string): string => {
  const lines = kindOf(scene, id);
  if (!lines) {
    return `${id} is not on the board`;
  }
  const chain = scene.groupChain(id);
  if (chain.length > 0) {
    lines.push(`inside ${chain.join(" < ")}`);
  }
  const box = scene.bounds(id);
  if (box) {
    lines.push(
      `bounds ${box.x.toFixed(1)}, ${box.y.toFixed(1)}, ${box.width.toFixed(1)} × ${box.height.toFixed(1)}`,
    );
  }
  return lines.join("\n");
};

/** A drawing to record into a group of its own: its id, the drawing, the group's meta, and where each op's source goes. */
export interface GroupDrawing {
  readonly id: string;
  readonly draw: (c: RecordingContext) => void;
  readonly meta: Record<string, JsonValue>;
}

/** The host's say in what the scene holds: where recorded ops came from, and the boxes of what keys name. */
type SceneHooks = Pick<BoardHooks, "recorded" | "boxOf">;

/** Records a drawing into a group of its own in the scene, replacing any group with that id. */
export const recordGroup = (
  scene: Scene,
  group: GroupDrawing & { recorder: RecordingContextOptions },
  hooks: SceneHooks,
): void => {
  const context = new RecordingContext(group.recorder);
  context.beginGroup({ id: group.id, meta: { source: "drawn", ...group.meta } });
  group.draw(context);
  context.endGroup();
  const sources = context.getSources();
  const doc = context.getDocument();
  scene.replaceGroup(group.id, doc).forEach((opId, i) => {
    const source = sources.get(nth(doc.ops, i).id);
    if (source !== undefined) {
      hooks.recorded?.(opId, source);
    }
  });
};

/** Whether a group or an op of this id is in the scene. */
export const existsIn = (scene: Scene, id: string): boolean =>
  scene.getGroup(id) !== undefined || scene.get(id) !== undefined;

/**
 * The world box around some ops and groups; or, by its key, of what an arrow's end holds: the host's answer when it
 * gives one, else the thing a `board:` key (or a bare id) names.
 */
export const boxIn = (
  scene: Scene,
  what: string | readonly string[],
  hooks: SceneHooks,
): Rect | null => {
  if (typeof what !== "string") {
    return union(what.map((id) => scene.bounds(id) ?? null));
  }
  const answer = hooks.boxOf?.(what);
  if (answer !== undefined) {
    return answer;
  }
  const id = what.startsWith("board:") ? what.slice("board:".length) : what;
  return existsIn(scene, id) ? (scene.bounds(id) ?? null) : null;
};

/** Takes things out of the scene, with any component drawn in them. */
export const removeFrom = (scene: Scene, components: Components, ids: readonly string[]): void => {
  for (const id of ids.filter((each) => existsIn(scene, each))) {
    scene.remove(id);
  }
  for (const id of components.ids.filter((each) => !scene.getGroup(each))) {
    components.unmount(id);
  }
};

/** The outermost group (or ungrouped op) at a world point, or null. */
export const outerIn = (scene: Scene, world: Point, tolerance: number): string | null => {
  const [hit] = scene.hitTest(world, { tolerance });
  return hit ? (hit.groups.at(-1) ?? hit.id) : null;
};
