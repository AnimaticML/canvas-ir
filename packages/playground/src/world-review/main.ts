import { mountCinema } from "./cinema";
import { mountDepth } from "./depth";
import { mountDocument } from "./document";
import { mountObservation } from "./observation";

const scenarios = new Map([
  ["interview-3d", mountDepth],
  ["document", mountDocument],
  ["cinema", mountCinema],
  ["observation", mountObservation],
]);

const scenario = scenarios.get(document.body.dataset.scenario ?? "");
scenario?.();
