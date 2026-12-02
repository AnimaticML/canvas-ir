// Everyone else in a take (people.ts), each solved on their own: from every camera that saw them, with the cameras as
// calibrated on the take's own person (two-view-people.ts), or from this camera alone.
import type { Body } from "./body";
import { agreedTake } from "./agree";
import { peopleOf, personTake } from "./people-take";
import { Solver } from "./solve";
import type { SolveOptions } from "./solve";
import type { Take } from "./take";
import { matchPeople } from "./two-view-people";
import { twoViewTake, twoViewWith } from "./two-view-take";
import type { TwoViewOptions } from "./two-view-take";

/** Each of the take's other people's bodies, frame by frame with the take's own, by their id in this camera. */
export const solvePeople = (
  take: Take,
  options: Partial<SolveOptions> & { twoView?: boolean; rigs?: TwoViewOptions["rigs"] } = {},
): Map<number, Body[]> => {
  const ids = peopleOf(take);
  const found =
    ids.length && options.twoView !== false
      ? twoViewTake(take, { height: options.height, rigs: options.rigs })
      : null;
  const matched = found ? matchPeople(take, found) : new Map<number, never>();
  // The height given is the take's own person's.
  const theirs = Object.fromEntries(
    Object.entries(options).filter(([key]) => key !== "height"),
  ) as typeof options;
  return new Map(
    ids.map((id) => {
      const alone = personTake(agreedTake(take), id, matched.get(id));
      const both = found ? twoViewWith(alone, found) : null;
      const solver = new Solver({ setup: take.setup, ...theirs });
      const camera = both?.camera ?? take.camera;
      return [id, (both?.frames ?? alone.frames).map((frame) => solver.solve(frame, camera))];
    }),
  );
};
