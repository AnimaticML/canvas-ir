import type { BreakableBoard } from "./breakable";

type Result = "playing" | "won" | "lost";

export type Turn = "approach" | "cross" | "wait";

function beyondWall(board: BreakableBoard): boolean {
  const { tile, wall } = board.read();
  return tile.position.z - tile.size / 2 > (wall.position.z ?? 0) + wall.depth / 2;
}

export class TabletopChallenge {
  private pending: Turn | undefined;

  private remaining = 2;

  private result: Result = "playing";

  constructor(private readonly board: BreakableBoard) {}

  propose(action: Turn): void {
    if (this.result === "playing") {
      this.pending = action;
    }
  }

  confirm(): boolean {
    const action = this.pending;
    if (!action || this.result !== "playing") {
      return false;
    }
    this.pending = undefined;
    this.remaining -= 1;
    if (action === "cross" && this.board.read().wall.peakImpulse === 0) {
      this.result = "lost";
      return true;
    }
    const speeds = { approach: 1.8, cross: 6, wait: 0 };
    for (let tick = 0; tick < 150; tick += 1) {
      this.board.step(speeds[action]);
    }
    if (beyondWall(this.board)) {
      this.result = "won";
    } else if (this.remaining === 0) {
      this.result = "lost";
    }
    return true;
  }

  read() {
    return { remaining: this.remaining, pending: this.pending, result: this.result };
  }
}

export const arcadeTicks = 120;

export class ArcadeChallenge {
  private tick = 0;

  private boost = 30;

  private result: Result = "playing";

  constructor(private readonly board: BreakableBoard) {}

  advanceTo(target: number, held: boolean): void {
    const limit = Math.min(arcadeTicks, target);
    while (this.tick < limit && this.result === "playing") {
      const boosted = held && this.boost > 0;
      if (boosted) {
        this.boost -= 1;
      }
      this.board.step(boosted ? 6 : 1.8);
      this.tick += 1;
      if (beyondWall(this.board)) {
        this.result = "won";
      } else if (this.tick === arcadeTicks) {
        this.result = "lost";
      }
    }
  }

  read() {
    return { left: arcadeTicks - this.tick, boost: this.boost, result: this.result };
  }
}
