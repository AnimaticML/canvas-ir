import { expect, test } from "bun:test";
import type { Body } from "../src/body";
import { capsuleSurface, hitBody } from "../src/hit-body";
import { solveTake } from "../src/solve";
import type { SolveOptions } from "../src/solve";
import { synthesize } from "../src/synthetic";
import type { Synth } from "../src/synthetic";
import { add, distance } from "../src/vec";
import type { WorldObject } from "../src/world-objects";
import { TABLE_SCRIPT, jointsOf, liftedAt, tableFor } from "./table-take";

const mean = (values: readonly number[]) =>
  values.reduce((sum, each) => sum + each, 0) / values.length;

/** While the real hands rest on the table: how far the solved hands are off it, and the wrists from the real ones. */
const scoreOf = (synth: Synth, table: WorldObject, options: Partial<SolveOptions>) => {
  const bodies: readonly Body[] = solveTake(synth.take, options);
  const gaps: number[] = [];
  const wrists: number[] = [];
  let into = 0;
  bodies.forEach((body, i) => {
    const real = synth.truth[i];
    if (!body.root || !real) {
      return;
    }
    const hands = hitBody(jointsOf(body), body.root, synth.proportions).filter((each) =>
      each.name.endsWith("Hand"),
    );
    const surfaces = hands.map((hand) => capsuleSurface(hand, [table])?.distance ?? Infinity);
    into += surfaces.filter((gap) => gap < -0.01).length;
    if (liftedAt(i / 30) > 0 || liftedAt(i / 30 - 0.2) > 0) {
      return;
    }
    gaps.push(...surfaces.map(Math.abs));
    for (const wrist of ["leftWrist", "rightWrist"] as const) {
      wrists.push(
        distance(add(body.root, body.joints[wrist].p), add(real.root, real.joints[wrist])),
      );
    }
  });
  return { gap: mean(gaps), wrist: mean(wrists), into };
};

test("touch: hands laid on a known table lie on it, and none goes through it", () => {
  for (const seed of [1, 2, 3]) {
    const synth = synthesize(TABLE_SCRIPT, { seed, worldNoise: 0.03, imageNoise: 0.004 });
    const table = tableFor(synth);
    const [loose, touching] = [
      scoreOf(synth, table, {}),
      scoreOf(synth, table, { world: [table] }),
    ];
    expect(touching.gap).toBeLessThan(0.5 * loose.gap);
    expect(touching.into).toBe(0);
    expect(touching.wrist).toBeLessThan(loose.wrist);
  }
});

test("touch: with a clean tracker, holding the hands costs almost nothing", () => {
  const synth = synthesize(TABLE_SCRIPT, { seed: 1 });
  const table = tableFor(synth);
  const [loose, touching] = [scoreOf(synth, table, {}), scoreOf(synth, table, { world: [table] })];
  expect(touching.gap).toBeLessThan(0.002);
  expect(touching.wrist).toBeLessThan(loose.wrist + 0.004);
});
