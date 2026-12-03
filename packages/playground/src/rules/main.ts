import HavokPhysics from "@babylonjs/havok";
import { BreakableBoard } from "@canvas-ir/world-example/breakable";
import source from "@canvas-ir/world-example/breakable.world" with { type: "text" };
import { ArcadeChallenge, TabletopChallenge } from "@canvas-ir/world-example/challenges";
import type { Turn } from "@canvas-ir/world-example/challenges";
import { drawBoard } from "../breakable/view";
import { element } from "../world/controls";

type BoardFactory = () => BreakableBoard;

class ChallengeView {
  readonly status = element("result", HTMLParagraphElement);

  readonly counter = element("counter", HTMLOutputElement);

  private readonly preview = document.querySelector<SVGSVGElement>("#corridor");

  draw(board: BreakableBoard): void {
    if (this.preview) {
      drawBoard(this.preview, board.read());
    }
  }
}

class TabletopReview {
  private readonly view = new ChallengeView();

  private board: BreakableBoard;

  private game: TabletopChallenge;

  private readonly confirm = element("confirm", HTMLButtonElement);

  constructor(private readonly createBoard: BoardFactory) {
    this.board = createBoard();
    this.game = new TabletopChallenge(this.board);
    for (const action of ["approach", "cross", "wait"] as const) {
      element(action, HTMLButtonElement).addEventListener("click", () => {
        this.propose(action);
      });
    }
    this.confirm.addEventListener("click", () => {
      this.game.confirm();
      this.render();
    });
    element("reset", HTMLButtonElement).addEventListener("click", () => {
      this.board.dispose();
      this.board = this.createBoard();
      this.game = new TabletopChallenge(this.board);
      this.render();
    });
    window.addEventListener("pagehide", () => {
      this.board.dispose();
    });
    this.render();
  }

  private propose(action: Turn): void {
    this.game.propose(action);
    this.render();
  }

  private render(): void {
    const { result, remaining, pending } = this.game.read();
    this.confirm.disabled = pending === undefined;
    this.view.draw(this.board);
    this.view.counter.value = `${String(remaining)} ${remaining === 1 ? "turn" : "turns"} left`;
    if (result === "playing") {
      this.view.status.textContent = pending ? `Confirm ${pending}?` : "Choose a move";
      return;
    }
    this.view.status.textContent = result === "won" ? "Tile delivered" : "Delivery failed";
  }
}

class ArcadeReview {
  private readonly view = new ChallengeView();

  private board: BreakableBoard;

  private game: ArcadeChallenge;

  private time: number | undefined;

  private held = false;

  private frame = 0;

  private readonly start = element("start", HTMLButtonElement);

  constructor(private readonly createBoard: BoardFactory) {
    this.board = createBoard();
    this.game = new ArcadeChallenge(this.board);
    this.start.addEventListener("click", () => {
      this.begin();
    });
    element("reset", HTMLButtonElement).addEventListener("click", () => {
      this.stop();
      this.board.dispose();
      this.board = this.createBoard();
      this.game = new ArcadeChallenge(this.board);
      this.start.disabled = false;
      this.render();
    });
    this.wireBoost();
    window.addEventListener("pagehide", () => {
      this.stop();
      this.board.dispose();
    });
    this.render();
  }

  private wireBoost(): void {
    const boost = element("boost", HTMLButtonElement);
    boost.addEventListener("pointerdown", (event) => {
      boost.setPointerCapture(event.pointerId);
      this.setBoost(true);
    });
    for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
      boost.addEventListener(event, () => {
        this.setBoost(false);
      });
    }
    window.addEventListener("keydown", (event) => {
      if (event.code === "Space" && this.time !== undefined) {
        event.preventDefault();
        this.setBoost(true);
      }
    });
    window.addEventListener("keyup", (event) => {
      if (event.code === "Space") {
        this.setBoost(false);
      }
    });
    window.addEventListener("blur", () => {
      this.setBoost(false);
    });
  }

  private setBoost(held: boolean): void {
    this.advance(performance.now());
    this.held = held && this.time !== undefined;
  }

  private begin(): void {
    this.start.disabled = true;
    this.time = performance.now();
    const animate = (now: number): void => {
      this.advance(now);
      if (this.time !== undefined) {
        this.frame = requestAnimationFrame(animate);
      }
    };
    this.frame = requestAnimationFrame(animate);
    this.render();
  }

  private advance(now: number): void {
    if (this.time === undefined) {
      return;
    }
    this.game.advanceTo(Math.floor((now - this.time) * 0.06), this.held);
    if (this.game.read().result !== "playing") {
      this.stop();
    }
    this.render();
  }

  private stop(): void {
    cancelAnimationFrame(this.frame);
    this.time = undefined;
    this.held = false;
  }

  private render(): void {
    const { result, left, boost } = this.game.read();
    this.view.draw(this.board);
    this.view.counter.value = `${(left / 60).toFixed(1)} s · boost ${String(boost)} ticks`;
    if (result === "playing") {
      this.view.status.textContent = this.time === undefined ? "Ready" : "Cross the wall";
      return;
    }
    this.view.status.textContent = result === "won" ? "Tile delivered" : "Time expired";
  }
}

try {
  const wasm = await HavokPhysics({ locateFile: () => "./HavokPhysics.wasm" });
  const createBoard = () => BreakableBoard.open(source, wasm);
  const arcade = new URL(location.href).searchParams.get("mode") === "arcade";
  element("title", HTMLHeadingElement).textContent = arcade
    ? "Timed crossing"
    : "Two-turn delivery";
  element("tabletop-rules", HTMLFieldSetElement).hidden = arcade;
  element("arcade-rules", HTMLFieldSetElement).hidden = !arcade;
  if (arcade) {
    new ArcadeReview(createBoard);
  } else {
    new TabletopReview(createBoard);
  }
  element("reset", HTMLButtonElement).disabled = false;
} catch (error) {
  element("result", HTMLParagraphElement).textContent =
    error instanceof Error ? error.message : String(error);
}
