// The course Pelican Ride ships with. `courseSource` saves it as a World file.
import { crateBody, groundY } from "./game-course";
import type { Course, Feature } from "./game-course";

const BASE = 420;

const FEATURES: readonly Feature[] = [
  // Rolling hills.
  { shape: "bump", at: 900, width: 260, height: 60 },
  { shape: "bump", at: 1350, width: 200, height: 34 },
  // A kicker before the first lake: up a ramp that ends at the water.
  { shape: "ramp", from: 1560, to: 1880, height: 110 },
  // Bumps, a crate wall at 2600, a big hill.
  { shape: "bump", at: 2350, width: 70, height: 22 },
  { shape: "bump", at: 2470, width: 70, height: 22 },
  { shape: "bump", at: 3150, width: 330, height: 150 },
  // The long jump: a long ramp to the second lake, which only flight crosses.
  { shape: "ramp", from: 3600, to: 4100, height: 160 },
  // Down to the finish over two humps, and a dip.
  { shape: "bump", at: 5200, width: 160, height: 50 },
  { shape: "bump", at: 5600, width: 120, height: 40 },
  { shape: "bump", at: 6300, width: 400, height: -60 },
];

const FIRST_LAKE = { from: 1880, to: 2180 };

const SECOND_LAKE = { from: 4100, to: 4720 };

const LAKES = [FIRST_LAKE, SECOND_LAKE];

const terrain = { base: BASE, end: 7000, features: FEATURES, lakes: LAKES };

const ground = (x: number): number =>
  groundY({ ...terrain, fish: [], checkpoints: [], crates: [], signs: [] }, x);

/** Fish over the lakes, where only a flight reaches, and a few on the hills. */
const FISH = [
  ...[0.2, 0.4, 0.6, 0.8].map((t) => ({
    x: FIRST_LAKE.from + t * (FIRST_LAKE.to - FIRST_LAKE.from),
    y: BASE - 200 - Math.sin(t * Math.PI) * 60,
  })),
  ...[0.12, 0.3, 0.5, 0.7, 0.88].map((t) => ({
    x: SECOND_LAKE.from + t * (SECOND_LAKE.to - SECOND_LAKE.from),
    y: BASE - 290 - Math.sin(t * Math.PI) * 70,
  })),
  { x: 900, y: ground(900) - 50 },
  { x: 3150, y: ground(3150) - 60 },
  { x: 5200, y: ground(5200) - 60 },
];

const crate = (x: number, y: number) => ({ x, y, size: 32, body: crateBody(32, 1.2) });

/** A wall of three crates to push through or hop over, and a stack of two on the big hill. */
const CRATES = [
  ...[0, 1].flatMap((row) =>
    Array.from({ length: 2 - row }, (...[, column]) =>
      crate(2620 + column * 34 + row * 17, ground(2620) - 17 - row * 34),
    ),
  ),
  ...[0, 1].map((row) => crate(5850, ground(5850) - 17 - row * 34)),
];

export const PELICAN_COURSE: Course = {
  ...terrain,
  fish: FISH,
  checkpoints: [120, 1180, 2280, 3540, 4860],
  crates: CRATES,
  signs: [
    { x: 260, text: "→ to pedal, ← to brake" },
    { x: 1500, text: "Space to flap!" },
    { x: 2470, text: "Crates! Flap to hop" },
    { x: 3560, text: "Fish refill your wings" },
  ],
};
