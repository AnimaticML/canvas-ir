import { expect, test } from "bun:test";
import {
  compileCorrectives,
  correctiveWeights,
  localX,
  parseExpression,
} from "../src/motion/correctives";
import spec from "../src/motion/mannequin.correctives.json";

// The weights Blender's drivers give for these turns, worked out by evaluating the same expressions in Python.
const CASES: { angles: Record<string, number>; weights: Record<string, number> }[] = [
  {
    angles: { "thigh.L": -1.2, "thigh.R": -0.3, spine: 0.2, chest: 0.1, upper_chest: 0.1 },
    weights: {
      "hipFlexContour.L": 0.84375,
      "hipFlexContour.R": 0,
      seatedSupport: 0,
      "hipDeepSmooth.L": 0,
      "hipDeepSmooth.R": 0,
      abdomenBendSmooth: 0.021505859,
      abdomenTuckSmooth: 0.006494141,
      "hipMaxSmooth.L": 0,
      "hipMaxSmooth.R": 0,
    },
  },
  {
    angles: { "thigh.L": -2.5, "thigh.R": -2.0, spine: 0.4, chest: 0.2, upper_chest: 0.1 },
    weights: {
      "hipFlexContour.L": 0.135184342,
      "hipFlexContour.R": 1,
      seatedSupport: 0,
      "hipDeepSmooth.L": 0.554536541,
      "hipDeepSmooth.R": 0.589180833,
      abdomenBendSmooth: 0,
      abdomenTuckSmooth: 0.784,
      "hipMaxSmooth.L": 0.445463459,
      "hipMaxSmooth.R": 0,
    },
  },
  {
    angles: { "thigh.L": -2.6, "thigh.R": -0.9, spine: 0.0, chest: 0.0, upper_chest: 0.1 },
    weights: {
      "hipFlexContour.L": 0.016841147,
      "hipFlexContour.R": 0.31640625,
      seatedSupport: 0,
      "hipDeepSmooth.L": 0.186460988,
      "hipDeepSmooth.R": 0,
      abdomenBendSmooth: 0,
      abdomenTuckSmooth: 0,
      "hipMaxSmooth.L": 0.813539012,
      "hipMaxSmooth.R": 0,
    },
  },
  {
    angles: { "thigh.L": 0.3, "thigh.R": 0.1, spine: 0.0, chest: 0.0, upper_chest: 0.1 },
    weights: {
      "hipFlexContour.L": 0,
      "hipFlexContour.R": 0,
      seatedSupport: 0,
      "hipDeepSmooth.L": 0,
      "hipDeepSmooth.R": 0,
      abdomenBendSmooth: 0,
      abdomenTuckSmooth: 0,
      "hipMaxSmooth.L": 0,
      "hipMaxSmooth.R": 0,
    },
  },
];

test("correctives: expressions read as Python reads them", () => {
  const run = (text: string, values: Record<string, number> = {}) =>
    parseExpression(text)(new Map(Object.entries(values)));
  expect(run("1+2*3")).toBe(7);
  expect(run("-2**2")).toBe(-4);
  expect(run("2**3**2")).toBe(512);
  expect(run("(1-x)/4", { x: -3 })).toBe(1);
  expect(run("min(1,max(0,(-x-0.6)/0.8))", { x: -1 })).toBeCloseTo(0.5);
  expect(run("f*f*(3-2*f)", { f: 0.5 })).toBe(0.5);
  expect(() => run("1 +")).toThrow();
  expect(() => run("abs(1)")).toThrow();
  expect(() => run("1; 2")).toThrow();
});

test("correctives: a bone's turn about its own X, from its rest", () => {
  const rest = { x: -1, y: 0, z: 0, w: 0 };
  const half = -0.6;
  // The thigh's rest, then a further turn of -1.2 rad about its own X.
  const now = {
    x: rest.w * Math.sin(half) + rest.x * Math.cos(half),
    y: rest.y * Math.cos(half) + rest.z * Math.sin(half),
    z: rest.z * Math.cos(half) - rest.y * Math.sin(half),
    w: rest.w * Math.cos(half) - rest.x * Math.sin(half),
  };
  expect(localX(rest, now)).toBeCloseTo(-1.2);
  expect(localX(rest, rest)).toBeCloseTo(0);
});

test("correctives: the mannequin's shapes weigh what Blender's drivers would", () => {
  const compiled = compileCorrectives(spec);
  for (const { angles, weights } of CASES) {
    const got = correctiveWeights(compiled, (bone) => angles[bone] ?? 0);
    for (const [name, weight] of Object.entries(weights)) {
      expect(got.get(name) ?? Number.NaN).toBeCloseTo(weight, 6);
    }
  }
  expect(
    correctiveWeights(compiled, () => 0, { seatedSupport: 0.7 }).get("seatedSupport"),
  ).toBeCloseTo(0.7);
});
