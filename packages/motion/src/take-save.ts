// Takes as text: landmarks as short arrays of rounded numbers, as a take is saved and as cameras in a room share what
// they see; everyone else in view kept beside the person the take is of.
import type { FaceObservation } from "./face";
import type { SeenObject } from "./objects";
import type { Landmark } from "./landmarks";
import { nth } from "./nth";
import type { Frame, HandObservation, OtherPerson, Take, TakeOther } from "./take";

const round = (n: number, places: number): number => {
  const k = 10 ** places;
  return Math.round(n * k) / k;
};

const pack = (landmark: Landmark, places: number): number[] => {
  const out = [round(landmark.x, places), round(landmark.y, places), round(landmark.z, places)];
  if (landmark.visibility !== undefined) {
    out.push(round(landmark.visibility, 3));
  }
  return out;
};

const unpack = (values: readonly number[]): Landmark =>
  values.length > 3
    ? { x: nth(values, 0), y: nth(values, 1), z: nth(values, 2), visibility: nth(values, 3) }
    : { x: nth(values, 0), y: nth(values, 1), z: nth(values, 2) };

/** Image landmarks to a hundred-thousandth of the image, world ones to a tenth of a millimeter. */
const packLandmarks = (seen: { image: readonly Landmark[]; world: readonly Landmark[] }) => ({
  image: seen.image.map((landmark) => pack(landmark, 5)),
  world: seen.world.map((landmark) => pack(landmark, 4)),
});

/** A frame as short arrays of rounded numbers, as a take is saved and as cameras in a room share what they see. */
const packHands = (hands: readonly HandObservation[]) =>
  hands.map((hand) => ({ side: hand.side, score: round(hand.score, 3), ...packLandmarks(hand) }));

const packPerson = (person: OtherPerson) => ({
  id: person.id,
  ...(person.pose ? { pose: packLandmarks(person.pose) } : {}),
  hands: packHands(person.hands),
});

/** The face's weights to a hundredth, its points as the image's. */
const packFace = (face: FaceObservation) => ({
  weights: face.weights.map((weight) => round(weight, 2)),
  points: face.points.map((point) => pack(point, 5)),
  size: round(face.size, 1),
});

/** An object's score to a hundredth, its box to a hundred-thousandth of the image. */
const packObject = (object: SeenObject) => ({
  name: object.name,
  score: round(object.score, 2),
  box: {
    x: round(object.box.x, 5),
    y: round(object.box.y, 5),
    width: round(object.box.width, 5),
    height: round(object.box.height, 5),
  },
});

export const packFrame = (frame: Frame) => ({
  t: round(frame.t, 1),
  ...(frame.pose ? { pose: packLandmarks(frame.pose) } : {}),
  hands: packHands(frame.hands),
  ...(frame.face ? { face: packFace(frame.face) } : {}),
  ...(frame.people?.length ? { people: frame.people.map(packPerson) } : {}),
  ...(frame.objects?.length ? { objects: frame.objects.map(packObject) } : {}),
});

const packOther = (other: TakeOther) => ({ ...other, frames: other.frames.map(packFrame) });

/** A take as JSON text, its landmarks as short arrays rounded to a tenth of a millimeter or a hundred-thousandth of the image. */
export const saveTake = (take: Take): string =>
  JSON.stringify({
    ...take,
    frames: take.frames.map(packFrame),
    ...(take.other ? { other: packOther(take.other) } : {}),
    ...(take.others ? { others: take.others.map(packOther) } : {}),
  });

type PackedFrame = ReturnType<typeof packFrame>;

type PackedPose = ReturnType<typeof packLandmarks>;

const unpackPose = (pose: PackedPose) => ({
  image: pose.image.map(unpack),
  world: pose.world.map(unpack),
});

const unpackHands = (hands: PackedFrame["hands"]): HandObservation[] =>
  hands.map((hand) => ({ side: hand.side, score: hand.score, ...unpackPose(hand) }));

const unpackPerson = (person: ReturnType<typeof packPerson>): OtherPerson => ({
  id: person.id,
  ...(person.pose ? { pose: unpackPose(person.pose) } : {}),
  hands: unpackHands(person.hands),
});

/** A frame from `packFrame`'s arrays; older takes may have no hands. */
export const unpackFrame = (
  frame: Omit<PackedFrame, "hands"> & { hands?: PackedFrame["hands"] },
): Frame => ({
  t: frame.t,
  ...(frame.pose ? { pose: unpackPose(frame.pose) } : {}),
  hands: unpackHands(frame.hands ?? []),
  ...(frame.face ? { face: { ...frame.face, points: frame.face.points.map(unpack) } } : {}),
  ...(frame.people ? { people: frame.people.map(unpackPerson) } : {}),
  ...(frame.objects ? { objects: frame.objects } : {}),
});

type PackedOther = Omit<TakeOther, "frames"> & { frames: PackedFrame[] };

const unpackOther = (other: PackedOther): TakeOther => ({
  ...other,
  frames: other.frames.map(unpackFrame),
});

/** Reads a take saved by `saveTake`. Throws on anything that isn't one. */
export const loadTake = (text: string): Take => {
  const raw = JSON.parse(text) as { version?: number; frames?: unknown[] } & Record<
    string,
    unknown
  >;
  if (raw.version !== 1 || !Array.isArray(raw.frames)) {
    throw new Error("not a motion take");
  }
  const frames = (raw.frames as PackedFrame[]).map(unpackFrame);
  const other = raw.other as PackedOther | undefined;
  const others = raw.others as PackedOther[] | undefined;
  return {
    ...(raw as unknown as Take),
    frames,
    ...(other ? { other: unpackOther(other) } : {}),
    ...(others ? { others: others.map(unpackOther) } : {}),
  };
};
