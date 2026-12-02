import HavokPhysics from "@babylonjs/havok";
import { createPlay } from "@canvas-ir/world-example/play";
import source from "@canvas-ir/world-example/play.world" with { type: "text" };
import { bindReview, frames, report, svgFrames } from "./ui";

type Play = ReturnType<typeof createPlay>;

type View = Parameters<Play["capture"]>[0];

type Submission = ReturnType<Play["session"]["submit"]>;

async function renderPlay(
  { session, capture }: Play,
  view: View,
  submission?: Submission,
): Promise<void> {
  const observation = await capture(view, "token");
  frames(...svgFrames(observation));
  report({
    ...session.read(),
    submission,
    outcomes: session.outcomes(),
    observation: observation.status === "ready" ? observation.answers : observation,
  });
}

async function mountPlay(): Promise<void> {
  const wasm = await HavokPhysics({
    locateFile: () => new URL("../HavokPhysics.wasm", document.baseURI).href,
  });
  const play = createPlay(source, wasm);
  const { session } = play;
  let view: View = "overview";
  let submission: Submission | undefined;

  function moveTo(destinationId: string): void {
    submission = session.submit({
      tick: session.read().tick + 1,
      intent: { kind: "move-to", objectId: "token", destinationId },
    });
  }

  bindReview(
    {
      "play-goal": () => {
        moveTo("goal");
      },
      "play-barrier": () => {
        moveTo("barrier");
      },
      "play-step": () => {
        session.advanceToTick(session.read().tick + 1);
      },
      "play-run": () => {
        session.advanceToTick(session.read().tick + 120);
      },
      "play-view": () => {
        view = view === "overview" ? "close" : "overview";
      },
    },
    () => renderPlay(play, view, submission),
  );
}

try {
  await mountPlay();
} catch (error) {
  const notice = document.getElementById("review-error");
  if (notice) {
    notice.textContent = error instanceof Error ? error.message : String(error);
    notice.hidden = false;
  }
}
