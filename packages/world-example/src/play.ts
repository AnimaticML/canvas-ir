import { SceneObserver } from "@canvas-ir/observation";
import { ActionSession } from "@canvas-ir/runtime/actions";
import type { WorldEntity, WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";
import { isBody } from "./body-component";
import { RecordingContext, Scene } from "canvas-ir";
import { AuthoringDocument } from "./authoring";
import { MoveRules } from "./move-rules";
import type { MoveTo, Rejection } from "./move-rules";
import { HavokBoard } from "./play-havok";
import { playPieces } from "./play-pieces";
import { sources } from "./sources";

export type { MoveTo } from "./move-rules";

const playHz = 60;

const playViews = {
  overview: { x: 0, y: 0, width: 360, height: 180 },
  close: { x: 54, y: 35, width: 252, height: 103 },
} as const;

type PlayView = keyof typeof playViews;

interface Piece {
  readonly id: string;
  readonly kind: string;
  readonly position: WorldPosition;
}

function boardLayout(entities: ReadonlyMap<string, WorldEntity>) {
  const positions = [...entities.values()].map(({ worldPosition }) => worldPosition);
  const x = positions.map((point) => point.x);
  const z = positions.map((point) => point.z ?? 0);
  const width = Math.max(...x) - Math.min(...x);
  const height = Math.max(...z) - Math.min(...z);
  const scale = Math.min(45, 360 / (width + 2), 180 / (height + 2));
  return { scale, x: Math.min(...x) + width / 2, z: Math.min(...z) + height / 2 };
}

function drawBoard(pieces: readonly Piece[], layout: ReturnType<typeof boardLayout>): Scene {
  const draw = new RecordingContext();
  const ordered = pieces
    .slice()
    .sort((first, second) => Number(first.kind === "movable") - Number(second.kind === "movable"));
  for (const piece of ordered) {
    const style = playPieces.get(piece.kind);
    if (!style) {
      continue;
    }
    const x = 180 + (piece.position.x - layout.x) * layout.scale;
    const y = 90 + ((piece.position.z ?? 0) - layout.z) * layout.scale;
    const size = style.size * layout.scale;
    const half = size / 2;
    draw.beginGroup({ id: piece.id });
    draw.fillStyle = style.paint;
    draw.fillRect(x - half, y - half, size, size);
    draw.endGroup();
  }
  return new Scene(draw.getDocument());
}

type PlaySession = ActionSession<MoveTo, Piece[], Rejection>;

function createCapture(session: PlaySession, authoring: AuthoringDocument) {
  const ids = sources(authoring.world);
  const layout = boardLayout(pieceEntities(authoring.world));
  return async (view: PlayView, objectId: string) => {
    const { state } = session.read();
    const observer = new SceneObserver(drawBoard(state, layout), {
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

function piecesFor(authoring: AuthoringDocument) {
  if (authoring.world.space !== "3d") {
    throw new Error("Play boards require a 3D world");
  }
  const definitions = [...pieceEntities(authoring.world).values()];
  const idsOf = (kind: string) =>
    definitions.filter((entity) => entity.kind === kind).map(({ id }) => id);
  const unsupported = definitions.find(({ kind }) => !playPieces.has(kind));
  if (unsupported) {
    throw new Error(`Unsupported play piece ${unsupported.id} (${unsupported.kind})`);
  }
  const actors = idsOf("movable");
  const destinations = idsOf("destination");
  if (!actors.length || !destinations.length) {
    throw new Error("A play board needs a movable object and a destination");
  }
  return { actors, destinations, obstacles: idsOf("obstacle") };
}

/** The play pieces: every entity but the bodies attached to them. */
function pieceEntities(world: WorldSnapshot): ReadonlyMap<string, WorldEntity> {
  return new Map([...world.entities].filter(([, entity]) => !isBody(entity)));
}

export function createPlay(source: string, wasm: ConstructorParameters<typeof HavokBoard>[1]) {
  const authoring = new AuthoringDocument(source);
  const pieces = piecesFor(authoring);
  const { id } = authoring.world;
  const entities = pieceEntities(authoring.world);
  const board = new HavokBoard(authoring.world, wasm);
  const rules = new MoveRules(entities, board);
  const session = new ActionSession<MoveTo, Piece[], Rejection>({
    id: `${id}/${crypto.getRandomValues(new Uint32Array(4)).join("-")}`,
    hz: playHz,
    apply: (intent, tick) => rules.apply(intent, tick),
    backend: {
      read: () =>
        Array.from(entities.values(), ({ id, kind, worldPosition }) => ({
          id,
          kind,
          position: board.position(id) ?? worldPosition,
        })),
      step: (delta, tick) => {
        board.step(delta);
        rules.afterStep(tick);
      },
      dispose: () => {
        board.dispose();
      },
    },
  });
  return {
    session,
    pieces,
    terminalEvents: () => rules.events(),
    capture: createCapture(session, authoring),
  };
}
