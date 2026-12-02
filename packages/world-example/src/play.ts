import { SceneObserver } from "@canvas-ir/observation";
import { ActionSession } from "@canvas-ir/runtime/actions";
import type { ActionDecision } from "@canvas-ir/runtime/actions";
import type { WorldEntity, WorldPosition } from "@canvas-ir/world-document";
import { RecordingContext, Scene } from "canvas-ir";
import { AuthoringDocument } from "./authoring";
import { HavokBoard } from "./play-havok";
import { sources } from "./sources";

export interface MoveTo {
  readonly kind: "move-to";
  readonly objectId: string;
  readonly destinationId: string;
}

type Rejection = "not-movable" | "not-a-destination";

const playHz = 60;

const playViews = {
  overview: { x: 0, y: 0, width: 360, height: 180 },
  close: { x: 54, y: 35, width: 252, height: 103 },
} as const;

type PlayView = keyof typeof playViews;

function applyMove(
  intent: MoveTo,
  entities: ReadonlyMap<string, WorldEntity>,
  move: (id: string, target: WorldPosition) => void,
): ActionDecision<Rejection> {
  if (entities.get(intent.objectId)?.kind !== "movable") {
    return { status: "rejected", reason: "not-movable" };
  }
  const target = entities.get(intent.destinationId);
  if (target?.kind !== "destination") {
    return { status: "rejected", reason: "not-a-destination" };
  }
  move(intent.objectId, target.worldPosition);
  return { status: "accepted" };
}

function diagram(position: WorldPosition) {
  return { x: 180 + position.x * 45, y: 90 + (position.z ?? 0) * 45 };
}

const styles = new Map([
  ["movable", { size: 18, paint: "#1c5f86" }],
  ["obstacle", { size: 45, paint: "#765441" }],
  ["destination", { size: 29, paint: "#6caa75" }],
]);

interface Piece {
  readonly id: string;
  readonly kind: string;
  readonly position: WorldPosition;
}

function drawBoard(pieces: readonly Piece[]): Scene {
  const draw = new RecordingContext();
  const ordered = pieces
    .slice()
    .sort((first, second) => Number(first.kind === "movable") - Number(second.kind === "movable"));
  for (const piece of ordered) {
    const style = styles.get(piece.kind);
    if (!style) {
      continue;
    }
    const { x, y } = diagram(piece.position);
    const half = style.size / 2;
    draw.beginGroup({ id: piece.id });
    draw.fillStyle = style.paint;
    draw.fillRect(x - half, y - half, style.size, style.size);
    draw.endGroup();
  }
  return new Scene(draw.getDocument());
}

type PlaySession = ActionSession<MoveTo, Piece[], Rejection>;

function createCapture(session: PlaySession, authoring: AuthoringDocument) {
  const ids = sources(authoring.world);
  return async (view: PlayView, objectId: string) => {
    const { state } = session.read();
    const observer = new SceneObserver(drawBoard(state), {
      sources: ids,
      readState: () => {
        const { tick, clock } = session.read();
        return {
          instanceId: clock.instanceId,
          occurrenceId: view,
          coordinateSpace: "board-plan",
          clocks: [clock],
          revision: tick,
        };
      },
    });
    try {
      return await observer.capture({
        views: [{ id: view, rect: playViews[view] }],
        queries: [{ kind: "bounds", runtimeId: objectId }],
      });
    } finally {
      observer.dispose();
    }
  };
}

export function createPlay(source: string, wasm: ConstructorParameters<typeof HavokBoard>[1]) {
  const authoring = new AuthoringDocument(source);
  const { entities, id } = authoring.world;
  const board = new HavokBoard(entities, wasm);
  const session = new ActionSession<MoveTo, Piece[], Rejection>({
    id,
    hz: playHz,
    apply: (intent) =>
      applyMove(intent, entities, (objectId, target) => {
        board.move(objectId, target);
      }),
    backend: {
      read: () =>
        Array.from(entities.values(), ({ id, kind, worldPosition }) => ({
          id,
          kind,
          position: board.position(id) ?? worldPosition,
        })),
      step: (delta) => {
        board.step(delta);
      },
      dispose: () => {
        board.dispose();
      },
    },
  });
  return { session, capture: createCapture(session, authoring) };
}
