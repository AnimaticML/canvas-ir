// Who is who between cameras. Each camera keeps the people it sees by its own ids (people.ts); once the cameras are
// calibrated on the take's own person (two-view-take.ts), someone else seen by two cameras is the pair of people whose
// rays through the middle of the body pass nearest, over the moments both cameras see them.
import type { RigPeer } from "./camera-place";
import { P } from "./landmarks";
import type { Landmark } from "./landmarks";
import { namedCameras, peopleOf } from "./people-take";
import type { Who } from "./people-take";
import { projection } from "./place-root";
import { SETUPS } from "./setups";
import type { Frame, SeenPose, Take } from "./take";
import { closest, rayOf } from "./triangulate";
import type { Pinhole } from "./triangulate";
import { refocused } from "./two-view-match";
import { calibrationOf } from "./two-view-take";
import type { TwoViewTake } from "./two-view-take";

/** How far apart, in meters, the rays through two people's middles may pass on average and still be one person. */
const NEAR = 0.2;

/** How many moments both cameras must see two people in to call them one. */
const LEAST = 5;

/** How far apart in time a moment in each camera may be to be the same one, in ms. */
const WITHIN = 70;

/** The middle of a body in the image: of its shoulders and hips, when the tracker is sure of them all. */
const middleOf = (pose: SeenPose | undefined): Landmark | null => {
  const parts = [P.leftShoulder, P.rightShoulder, P.leftHip, P.rightHip].map(
    (index) => pose?.image[index],
  );
  const sure = parts.filter((point): point is Landmark => (point?.visibility ?? 1) >= 0.5);
  if (sure.length < parts.length) {
    return null;
  }
  const mean = (axis: "x" | "y") => sure.reduce((sum, point) => sum + point[axis], 0) / sure.length;
  return { x: mean("x"), y: mean("y"), z: 0 };
};

/** Each moment someone is seen by one camera: when, and the middle of their body in the image. */
const middlesOf = (frames: readonly Frame[], who: Who) =>
  frames.flatMap((frame) => {
    const seen = who === "main" ? frame : frame.people?.find((person) => person.id === who);
    const middle = middleOf(seen?.pose);
    return middle ? [{ t: frame.t, middle }] : [];
  });

type Middles = ReturnType<typeof middlesOf>;

/** The moment nearest `t`, within WITHIN. */
const nearest = (middles: Middles, t: number) => {
  const best = middles.reduce<Middles[number] | null>(
    (found, each) => (Math.abs(each.t - t) < Math.abs((found?.t ?? Infinity) - t) ? each : found),
    null,
  );
  return best && Math.abs(best.t - t) <= WITHIN ? best.middle : null;
};

/** How far apart the two people's rays pass on average, in meters; Infinity with too few moments together. */
const apart = (
  here: { middles: Middles; pinhole: Pinhole },
  there: Middles,
  peer: RigPeer & { offset: number },
): number => {
  const [pinA, pinB] = [
    refocused(here.pinhole, peer.rig.focal.a),
    refocused(peer.pinhole, peer.rig.focal.b),
  ];
  const gaps = here.middles.flatMap(({ t, middle }) => {
    const other = nearest(there, t + peer.offset);
    const met = other && closest({ a: rayOf(middle, pinA), b: rayOf(other, pinB) }, peer.rig.pair);
    return met && met.depthA > 0 && met.depthB > 0 ? [met.gap] : [];
  });
  return gaps.length < LEAST ? Infinity : gaps.reduce((sum, gap) => sum + gap, 0) / gaps.length;
};

/** Whoever each of this camera's other people is in one other camera: each pair nearest first, each used once. */
const matchedWith = (take: Take, peer: RigPeer & { offset: number }, ids: readonly number[]) => {
  const camera = namedCameras(take).find((other) => other.peer === peer.peer);
  const theirs = camera ? peopleOf({ ...take, frames: camera.frames }) : [];
  const pinhole = projection(take.camera, SETUPS[take.setup]);
  const pairs = ids.flatMap((id) => {
    const here = { middles: middlesOf(take.frames, id), pinhole };
    return theirs.map((them) => ({
      id,
      them,
      gap: apart(here, middlesOf(camera?.frames ?? [], them), peer),
    }));
  });
  pairs.sort((first, second) => first.gap - second.gap);
  const found = new Map<number, number>();
  for (const { id, them, gap } of pairs) {
    if (gap < NEAR && !found.has(id) && ![...found.values()].includes(them)) {
      found.set(id, them);
    }
  }
  return found;
};

/**
 * Whoever each of the take's other people is in each other camera, by the camera's name, from the cameras as
 * calibrated on the take's own person; a camera that never saw them is left out.
 */
export const matchPeople = (take: Take, found: TwoViewTake): Map<number, Map<string, Who>> => {
  const ids = peopleOf(take);
  const matched = new Map(ids.map((id) => [id, new Map<string, Who>()]));
  for (const peer of calibrationOf(found)) {
    for (const [id, them] of matchedWith(take, peer, ids)) {
      matched.get(id)?.set(peer.peer, them);
    }
  }
  return matched;
};
