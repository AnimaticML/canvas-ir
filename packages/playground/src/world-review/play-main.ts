import HavokPhysics from "@babylonjs/havok";
import { createPlay } from "@canvas-ir/world-example/play";
import source from "@canvas-ir/world-example/play.world" with { type: "text" };
import { element, options } from "../world/controls";
import { moveIntent } from "./play-input";
import type { MoveSelection } from "./play-input";
import { mountTabletop } from "./tabletop-camera";
import { bindReview, frames, report, svgFrames } from "./ui";

type Play = ReturnType<typeof createPlay>;

type Wasm = Parameters<typeof createPlay>[1];

class PlayReview {
  private play: Play;

  private view: Parameters<Play["capture"]>[0] = "overview";

  private submission: ReturnType<Play["session"]["submit"]> | undefined;

  private correlation = 0;

  private tabletop: ReturnType<typeof mountTabletop> | undefined;

  private readonly actor = element("play-actor", HTMLSelectElement);

  private readonly destination = element("play-destination", HTMLSelectElement);

  private readonly file = element("play-board", HTMLInputElement);

  constructor(private readonly wasm: Wasm) {
    this.play = createPlay(source, wasm);
    this.showPieces();
    this.wire();
  }

  private wire(): void {
    const run = bindReview(
      {
        "play-goal": () => {
          this.moveTo(this.destination.value);
        },
        "play-barrier": () => {
          const obstacle = this.play.pieces.obstacles[0];
          if (obstacle) {
            this.moveTo(obstacle);
          }
        },
        "play-step": () => {
          this.advance(1);
        },
        "play-run": () => {
          this.advance(120);
        },
        "play-view": () => {
          this.view = this.view === "overview" ? "close" : "overview";
        },
      },
      () => this.render(),
    );
    this.file.addEventListener("change", () => {
      const file = this.file.files?.[0];
      this.file.value = "";
      if (file) {
        void run(async () => {
          this.load(await file.text());
        });
      }
    });
    this.actor.addEventListener("change", () => {
      void run();
    });
    this.wireTabletop(run);
  }

  private wireTabletop(run: ReturnType<typeof bindReview>): void {
    if (!new URLSearchParams(location.search).has("tabletop")) {
      return;
    }
    const tabletop = mountTabletop(this.tabletopSelection(), ({ objectId, destinationId }) => {
      void run(() => {
        this.moveTo(destinationId, objectId);
      });
    });
    this.tabletop = tabletop;
    const bind = (): void => {
      tabletop.bind(this.tabletopSelection());
    };
    this.actor.addEventListener("change", bind);
    this.destination.addEventListener("change", bind);
  }

  private tabletopSelection(): MoveSelection {
    return { objectId: this.actor.value, destinationId: this.destination.value };
  }

  private showPieces(): void {
    const { actors, destinations, obstacles } = this.play.pieces;
    options(this.actor, actors);
    options(this.destination, destinations);
    element("play-barrier", HTMLButtonElement).disabled = obstacles.length === 0;
  }

  private load(data: string): void {
    const next = createPlay(data, this.wasm);
    this.play.session.dispose();
    this.play = next;
    this.view = "overview";
    this.submission = undefined;
    this.correlation = 0;
    this.showPieces();
    this.tabletop?.bind(this.tabletopSelection());
  }

  private moveTo(destinationId: string, objectId = this.actor.value): void {
    const { session } = this.play;
    this.submission = session.submit({
      tick: session.read().tick + 1,
      intent: moveIntent({ objectId, destinationId }, `move-${String(++this.correlation)}`),
    });
  }

  private advance(ticks: number): void {
    const { session } = this.play;
    session.advanceToTick(session.read().tick + ticks);
  }

  private async render(): Promise<void> {
    const { session, capture, terminalEvents } = this.play;
    const observation = await capture(this.view, this.actor.value);
    frames(...svgFrames(observation));
    report({
      ...session.read(),
      submission: this.submission,
      outcomes: session.outcomes(),
      terminalEvents: terminalEvents(),
      observation: observation.status === "ready" ? observation.answers : observation,
    });
  }
}

try {
  const wasm = await HavokPhysics({
    locateFile: () => new URL("../HavokPhysics.wasm", document.baseURI).href,
  });
  new PlayReview(wasm);
} catch (error) {
  const notice = element("review-error", HTMLParagraphElement);
  notice.textContent = error instanceof Error ? error.message : String(error);
  notice.hidden = false;
}
