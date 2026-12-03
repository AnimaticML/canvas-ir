// Which of the objects the detector found are kept: none that were clicked away, and, when asked, only those near the
// tracked person's hands, so a cluttered room gives only what is being touched.
import { H, P, inBox } from "@canvas-ir/motion";
import type { Frame, SeenObject } from "@canvas-ir/motion";

/** How far past an object's box, in shares of the image, a hand still counts as near it. */
const NEAR = 0.05;

/** How much two boxes of the same kind must overlap, over their union, to be the same object. */
const SAME = 0.3;

type Box = SeenObject["box"];

/** How much two boxes overlap, over how much they cover together. */
const overlap = (first: Box, second: Box): number => {
  const width =
    Math.min(first.x + first.width, second.x + second.width) - Math.max(first.x, second.x);
  const height =
    Math.min(first.y + first.height, second.y + second.height) - Math.max(first.y, second.y);
  const shared = Math.max(0, width) * Math.max(0, height);
  const union = first.width * first.height + second.width * second.height - shared;
  return union > 0 ? shared / union : 0;
};

/** Whether an object is one clicked away: the same kind, much where it was. */
const isIgnored = (object: SeenObject, ignored: readonly SeenObject[]): boolean =>
  ignored.some((each) => each.name === object.name && overlap(each.box, object.box) >= SAME);

/** The points of the image where the person's hands are: the wrists the body tracker saw, and the hands' own points. */
const handPoints = (frame: Frame): { x: number; y: number }[] => {
  const image = frame.pose?.image ?? [];
  const wrists = [image[P.leftWrist], image[P.rightWrist]].filter(
    (point): point is NonNullable<typeof point> => !!point && (point.visibility ?? 1) >= 0.5,
  );
  const hands = frame.hands.flatMap((hand) => [hand.image[H.wrist], hand.image[H.middleMcp]]);
  return [...wrists, ...hands.filter((point): point is NonNullable<typeof point> => !!point)];
};

/** The objects to keep of those found in a frame. */
export const keepObjects = (
  found: readonly SeenObject[],
  frame: Frame,
  choice: { ignored: readonly SeenObject[]; nearHands: boolean },
): SeenObject[] => {
  const hands = choice.nearHands ? handPoints(frame) : [];
  return found.filter(
    (object) =>
      !isIgnored(object, choice.ignored) &&
      (!choice.nearHands || hands.some((point) => inBox(object.box, point, NEAR))),
  );
};

/** The object under a point of the image, the smallest if several are, to click away. */
export const objectAt = (
  objects: readonly SeenObject[],
  point: { x: number; y: number },
): SeenObject | undefined =>
  objects
    .filter((object) => inBox(object.box, point))
    .sort(
      (first, second) => first.box.width * first.box.height - second.box.width * second.box.height,
    )[0];
