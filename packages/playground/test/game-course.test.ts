import { expect, test } from "bun:test";
import { courseSource, groundY, readCourse } from "../src/game-course";
import { PELICAN_COURSE } from "../src/pelican-course";

const fixture = await Bun.file(new URL("../fixtures/pelican.course.world", import.meta.url)).text();

test("the course saves as a World file and reads back the same", () => {
  expect(courseSource(PELICAN_COURSE)).toBe(fixture);
  expect(readCourse(fixture)).toEqual(PELICAN_COURSE);
  expect(fixture).toContain('<entity id="crate 0" kind="crate" component="pin:crate">');
  expect(fixture).toContain('name="canvas-ir.body" declaration="1.0.0"');
});

test("the terrain's features give the ground the game rides on", () => {
  const ground = (x: number) => groundY(PELICAN_COURSE, x);
  expect(ground(0)).toBe(420);
  expect(ground(900)).toBe(360);
  // The kicker ends at the first lake: up to its edge, then nothing.
  expect(ground(1880)).toBe(310);
  expect(ground(1881)).toBe(420);
  expect(ground(6300)).toBe(480);
});

test("an edited course file changes the course", () => {
  const edited = readCourse(
    fixture
      .replace('"text":"Space to flap!"', '"text":"Flap with Space"')
      .replace('"mass":0.49152', '"mass":2'),
  );
  expect(edited.signs[1]?.text).toBe("Flap with Space");
  // Only the first crate was made heavier.
  expect(edited.crates.map(({ body }) => body.mass)).toEqual([
    2, 0.49152, 0.49152, 0.49152, 0.49152,
  ]);
});
