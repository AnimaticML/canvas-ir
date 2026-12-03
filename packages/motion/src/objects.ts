// Real objects an object detector found in the camera's image (EfficientDet in the lab): what each is and where its
// box is. A box alone says nothing of how far away the object is; what a body does with it does (surfaces.ts).

/** One object seen: its kind, as the detector names it, how sure it is, and its box, in shares of the image. */
export interface SeenObject {
  readonly name: string;
  readonly score: number;
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}

/** The kinds a hand can rest on, of the detector's: their tops are flat. */
export const SURFACE_NAMES: readonly string[] = ["dining table", "desk", "bench", "bed", "couch"];

/** Whether a point of the image, in shares of it, is within a box, grown by `margin` of the image each way. */
export const inBox = (
  box: SeenObject["box"],
  point: { x: number; y: number },
  margin = 0,
): boolean =>
  point.x >= box.x - margin &&
  point.x <= box.x + box.width + margin &&
  point.y >= box.y - margin &&
  point.y <= box.y + box.height + margin;
