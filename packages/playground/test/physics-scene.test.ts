import { expect, test } from "bun:test";
import { Scene } from "canvas-ir";
import { createSandbox } from "../src/physics-demo";
import { readSandbox, sandboxSource } from "../src/physics-scene";
import type { SandboxPiece } from "../src/physics-scene";

// The sandbox writes its caption; outside a browser, text is measured by this stand-in.
class TextMeasure {
  font = "";

  getContext() {
    return this;
  }

  measureText(text: string) {
    const width = text.length * 7;
    return {
      width,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: width,
      actualBoundingBoxAscent: 10,
      actualBoundingBoxDescent: 3,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    };
  }
}

Object.assign(globalThis, { OffscreenCanvas: TextMeasure });

test("the sandbox saves its pieces as World elements with bodies and reopens them", () => {
  const sandbox = createSandbox(new Scene({ version: 1, ops: [] }));
  for (let i = 0; i < 120; i++) {
    sandbox.physics.step(1 / 60);
  }
  const pieces = sandbox.pieces();
  expect(pieces).toHaveLength(18);
  const source = sandboxSource(pieces);
  expect(source).toContain('profile="canvas-ir.sandbox@1"');
  expect(source).toContain('name="canvas-ir.body" declaration="1.1.0"');
  const byId = (list: SandboxPiece[]) =>
    list.sort((first, second) => first.id.localeCompare(second.id));
  const read = byId(readSandbox(source));
  expect(read).toEqual(byId(pieces));
  const ball = read.find(({ kind }) => kind === "ball");
  expect(ball?.body).toMatchObject({ restitution: 0.45, collider: { shape: "sphere" } });

  const reopened = createSandbox(new Scene({ version: 1, ops: [] }), read);
  const again = byId(reopened.pieces());
  for (const [index, piece] of again.entries()) {
    expect(piece.x).toBeCloseTo(read[index]?.x ?? Number.NaN, 3);
    // The same turn, up to whole turns.
    const turn = piece.angle - (read[index]?.angle ?? Number.NaN);
    expect(Math.cos(turn)).toBeCloseTo(1, 6);
  }
  // Pieces dropped later are numbered after the saved ones.
  const [next] = reopened.drop(1);
  expect(read.some(({ id }) => id === next)).toBe(false);
});

test("a piece with a body the sandbox cannot read is refused", () => {
  const sandbox = createSandbox(new Scene({ version: 1, ops: [] }));
  const source = sandboxSource(sandbox.pieces());
  const broken = source.replace('"restitution":0.45', '"restitution":4.5');
  expect(() => readSandbox(broken)).toThrow("cannot be read");
});
