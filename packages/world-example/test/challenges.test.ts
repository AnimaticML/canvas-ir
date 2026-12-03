import { expect, test } from "bun:test";
import HavokPhysics from "@babylonjs/havok";
import { BreakableBoard } from "../src/breakable";
import { ArcadeChallenge, TabletopChallenge } from "../src/challenges";

const source = await Bun.file(new URL("../fixtures/breakable.world", import.meta.url)).text();

const wasmFile = Bun.file(
  new URL(import.meta.resolve("@babylonjs/havok/lib/esm/HavokPhysics.wasm")),
);

const wasm = await HavokPhysics({ wasmBinary: await wasmFile.arrayBuffer() });

function withBoard(run: (board: BreakableBoard) => void, document = source): void {
  const board = BreakableBoard.open(document, wasm);
  try {
    run(board);
  } finally {
    board.dispose();
  }
}

test("tabletop proposals wait for confirmation and two well-ordered turns open the passage", () => {
  withBoard((board) => {
    const game = new TabletopChallenge(board);
    const initial = board.read();
    game.propose("approach");
    expect(game.read()).toMatchObject({ remaining: 2, pending: "approach" });
    expect(board.read()).toEqual(initial);
    expect(game.confirm()).toBe(true);
    expect(game.confirm()).toBe(false);
    expect(game.read()).toMatchObject({ remaining: 1, result: "playing" });
    expect(board.read().wall.state).toBe("intact");
    game.propose("cross");
    expect(game.confirm()).toBe(true);
    expect(game.read()).toMatchObject({ remaining: 0, result: "won" });
    expect(board.read().wall.state).toBe("broken");
  });
});

test("crossing before establishing contact loses the tabletop puzzle", () => {
  withBoard((board) => {
    const game = new TabletopChallenge(board);
    game.propose("cross");
    game.confirm();
    expect(game.read()).toMatchObject({ result: "lost" });
    expect(board.read().wall.state).toBe("intact");
  });
});

test("boosting in time wins the arcade challenge while unboosted motion times out", () => {
  withBoard((board) => {
    const game = new ArcadeChallenge(board);
    game.advanceTo(30, true);
    game.advanceTo(120, false);
    expect(game.read().result).toBe("won");
    expect(game.read().boost).toBeLessThan(30);
    expect(game.read().left).toBeGreaterThan(0);
    expect(board.read().wall.state).toBe("broken");
  });
  withBoard((board) => {
    const game = new ArcadeChallenge(board);
    game.advanceTo(120, false);
    expect(game.read()).toMatchObject({ result: "lost", left: 0, boost: 30 });
    expect(board.read().wall.state).toBe("intact");
  });
});

test("both winning inputs stop at the same imported reinforced wall", async () => {
  const reinforced = await Bun.file(
    new URL("../fixtures/reinforced.world", import.meta.url),
  ).text();
  const wall = { id: "clay-screen", threshold: 10, state: "intact" };
  withBoard((board) => {
    const game = new TabletopChallenge(board);
    game.propose("approach");
    game.confirm();
    game.propose("cross");
    game.confirm();
    expect(game.read().result).toBe("lost");
    expect(board.read().wall).toMatchObject(wall);
    expect(board.crossed()).toBe(false);
  }, reinforced);
  withBoard((board) => {
    const game = new ArcadeChallenge(board);
    game.advanceTo(30, true);
    game.advanceTo(120, false);
    expect(game.read().result).toBe("lost");
    expect(board.read().wall).toMatchObject(wall);
    expect(board.crossed()).toBe(false);
  }, reinforced);
});
