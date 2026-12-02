import { createCinema } from "@canvas-ir/world-example";
import cinemaSource from "@canvas-ir/world-example/cinema.world" with { type: "text" };
import { element } from "../world/controls";
import { bindReview, frames, report, svgFrames } from "./ui";

type Cinema = ReturnType<typeof createCinema>;

function sampleRepeatedCut(cinema: Cinema) {
  const cut = { sourceStart: 2, duration: 1 };
  const before = cinema.stats().events;
  const first = cinema.sampleCut({ ...cut, parentStart: 0 }, 0.25);
  const repeated = cinema.sampleCut({ ...cut, parentStart: 10 }, 10.25);
  return { first, repeated, eventsBefore: before, eventsAfter: cinema.stats().events };
}

async function renderCinema(cinema: Cinema, paused: boolean, repeatedCut: unknown): Promise<void> {
  cinema.updateScreen();
  const observation = await cinema.capture();
  frames(...svgFrames(observation));
  report({
    world: cinema.execution.readClock(),
    screen: cinema.frame(),
    screenPaused: paused,
    ...cinema.stats(),
    repeatedCut,
  });
}

export function mountCinema(): void {
  const cinema = createCinema(cinemaSource);
  const screenButton = element("pause-screen", HTMLButtonElement);
  const seekInput = element("screen-time", HTMLInputElement);
  let paused = false;
  let repeatedCut: unknown;
  cinema.execution.advanceTo(0.25);

  function toggleScreen(): void {
    paused = !paused;
    cinema.execution.setPaused("screen", paused);
    screenButton.textContent = paused ? "Resume screen" : "Pause screen";
  }

  function seekScreen(): void {
    if (!seekInput.reportValidity()) {
      return;
    }
    cinema.execution.seekClock("screen", seekInput.valueAsNumber);
  }

  function repeatCut(): void {
    repeatedCut = sampleRepeatedCut(cinema);
  }

  function advanceWorld(): void {
    const { seconds } = cinema.execution.readClock();
    cinema.execution.advanceTo(Math.round((seconds + 0.1) * 1000) / 1000);
  }

  bindReview(
    {
      "pause-screen": toggleScreen,
      "seek-screen": seekScreen,
      "advance-world": advanceWorld,
      "repeat-cut": repeatCut,
    },
    () => renderCinema(cinema, paused, repeatedCut),
  );
}
