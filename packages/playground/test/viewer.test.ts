import { describe, expect, test } from "bun:test";
import { Matrix, Vector3 } from "@babylonjs/core/Maths/math.vector";
import { eyeFrom, fovFromIris } from "../src/face";
import { OneEuro, screenGeometry, throughWindow } from "../src/viewer";

const window = {
  center: new Vector3(0, 0, 10),
  right: new Vector3(1, 0, 0),
  up: new Vector3(0, 1, 0),
  forward: new Vector3(0, 0, 1),
  halfWidth: 4,
  halfHeight: 3,
};

const screen = { width: 0.4, height: 0.3 };

// Where a room point lands on the screen, -1 to 1, from an eye's position and projection looking along +z.
const onScreen = (p: Vector3, eye: Vector3, projection: Matrix): { x: number; y: number } => {
  const view = Matrix.LookAtLH(eye, eye.add(new Vector3(0, 0, 1)), Vector3.Up());
  const q = Vector3.TransformCoordinates(p, view.multiply(projection));
  return { x: q.x, y: q.y };
};

describe("looking through the screen", () => {
  test("the window's corners stay at the screen's corners wherever the eye is", () => {
    for (const eye of [
      { x: 0, y: 0, z: 0.5 },
      { x: 0.2, y: -0.1, z: 0.4 },
      { x: -0.3, y: 0.15, z: 0.9 },
    ]) {
      const { position, projection } = throughWindow(eye, screen, window, 0.1, 1000);
      const corner = onScreen(new Vector3(4, 3, 10), position, projection);
      expect(corner.x).toBeCloseTo(1, 5);
      expect(corner.y).toBeCloseTo(1, 5);
      const other = onScreen(new Vector3(-4, -3, 10), position, projection);
      expect(other.x).toBeCloseTo(-1, 5);
      expect(other.y).toBeCloseTo(-1, 5);
    }
  });

  test("what's behind the window moves against the eye, as through a real window", () => {
    const far = new Vector3(0, 0, 30);
    const left = throughWindow({ x: -0.1, y: 0, z: 0.5 }, screen, window, 0.1, 1000);
    const right = throughWindow({ x: 0.1, y: 0, z: 0.5 }, screen, window, 0.1, 1000);
    expect(onScreen(far, left.position, left.projection).x).toBeLessThan(0);
    expect(onScreen(far, right.position, right.projection).x).toBeGreaterThan(0);
  });

  test("the eye is placed in the room at the window's scale", () => {
    // 3 units of window over 0.15 m of screen: 20 units a meter.
    expect(
      throughWindow({ x: 0.1, y: 0, z: 0.5 }, screen, window, 0.1, 1000).position.asArray(),
    ).toEqual([2, 0, 0]);
  });
});

describe("the eye from the face", () => {
  const options = { fov: 60, camera: { x: 0, y: 0.17 } };
  const f = 320 / Math.tan(Math.PI / 6);
  /** A face with its eyes `span` pixels apart (outer corners) around (cx, cy), irises `iris` wide, looking `gaze` pixels aside, eyes open or not. */
  const face = (
    cx: number,
    cy: number,
    span: number,
    iris: number,
    o: { gaze?: number; open?: [boolean, boolean] } = {},
  ) => {
    const marks = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
    const put = (i: number, x: number, y: number) => (marks[i] = { x: x / 640, y: y / 480, z: 0 });
    const eye = span * 0.3;
    // The viewer's right eye is on the image's left.
    for (const [side, outer, inner, upper, lower, c, a, b, open] of [
      [-1, 33, 133, 159, 145, 468, 469, 471, o.open?.[0] ?? true],
      [1, 263, 362, 386, 374, 473, 474, 476, o.open?.[1] ?? true],
    ] as const) {
      const ox = cx + (side * span) / 2;
      const ix = ox - side * eye;
      const mid = (ox + ix) / 2;
      put(outer, ox, cy);
      put(inner, ix, cy);
      put(upper, mid, cy - (open ? eye * 0.15 : eye * 0.02));
      put(lower, mid, cy + (open ? eye * 0.15 : eye * 0.02));
      const g = mid + (o.gaze ?? 0);
      put(c, g, cy);
      put(a, g + iris / 2, cy);
      put(b, g - iris / 2, cy);
    }
    return marks;
  };

  test("how far apart the eyes look says how far away they are", () => {
    const near = eyeFrom(face(320, 240, 120, 16), 640, 480, options, 0.09)!;
    expect(near.eye.z).toBeCloseTo((f * 0.09) / 120, 6);
    expect(eyeFrom(face(320, 240, 60, 8), 640, 480, options, 0.09)!.eye.z).toBeCloseTo(
      near.eye.z * 2,
      6,
    );
  });

  test("a face on the image's left is the viewer's right, and the camera sits above the screen's middle", () => {
    const e = eyeFrom(face(200, 240, 120, 16), 640, 480, options)!.eye;
    expect(e.x).toBeGreaterThan(0);
    expect(e.y).toBeCloseTo(0.17, 6);
  });

  test("looking around or blinking doesn't move the eye", () => {
    const still = eyeFrom(face(300, 240, 120, 16), 640, 480, options)!.eye;
    expect(eyeFrom(face(300, 240, 120, 16, { gaze: 6 }), 640, 480, options)!.eye).toEqual(still);
    const blink = eyeFrom(face(300, 240, 120, 16, { open: [false, false] }), 640, 480, options)!;
    expect(blink.eye).toEqual(still);
    expect(blink.iris).toBeNull();
  });

  test("closing one eye doesn't move the view", () => {
    const both = eyeFrom(face(320, 240, 120, 16), 640, 480, options)!.eye;
    expect(
      eyeFrom(face(320, 240, 120, 16, { open: [true, false] }), 640, 480, options)!.eye,
    ).toEqual(both);
  });
});

test("the One Euro filter smooths a still signal and follows a moving one", () => {
  const f = new OneEuro(1, 0.5);
  let out = 0;
  for (let i = 0; i < 60; i++) {
    out = f.filter(i % 2 ? 0.01 : -0.01, i * 16);
  }
  expect(Math.abs(out)).toBeLessThan(0.005);
  for (let i = 60; i < 120; i++) {
    out = f.filter((i - 60) * 0.02, i * 16);
  }
  expect(out).toBeGreaterThan(1.0);
});

describe("calibrating", () => {
  test("a 14-inch 16:10 screen's canvas is its real size, with the webcam above its top edge", () => {
    // 1512 by 945 CSS pixels over 14 inches: about 4247 pixels a meter; the canvas below a 90-pixel toolbar.
    const g = screenGeometry({
      diagonalInches: 14,
      screen: { width: 1512, height: 945 },
      canvas: { left: 0, top: 90, width: 1512, height: 855 },
      webcam: { x: 0, y: 0.008 },
    });
    expect(g.width).toBeCloseTo(0.3016, 3);
    expect(g.camera.x).toBeCloseTo(0, 6);
    // From the canvas's middle up to the screen's top, then the bezel.
    expect(g.camera.y).toBeCloseTo(
      (90 + 855 / 2) / (Math.hypot(1512, 945) / (14 * 0.0254)) + 0.008,
      6,
    );
  });

  test("the webcam's angle comes back from how big an iris looks at a known distance", () => {
    const f = 320 / Math.tan((63 * Math.PI) / 360);
    expect(fovFromIris((f * 0.0117) / 0.307, 0.307, 640)).toBeCloseTo(63, 6);
  });
});
