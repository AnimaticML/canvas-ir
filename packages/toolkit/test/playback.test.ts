import { describe, expect, test } from "bun:test";
import type { ComponentHandle, ComponentSpec, RouterEvent } from "canvas-ir";
import { Playback, playButton, scrubber } from "../src/index";

const event = (input: object = {}, x = 0): RouterEvent =>
  ({ input, point: { x, y: 0 }, stopPropagation: () => {} }) as unknown as RouterEvent;

const fire = <S>(spec: ComponentSpec<S>, type: string, event: RouterEvent) =>
  (spec.on as Record<string, (e: RouterEvent, h: ComponentHandle<S>) => void>)[type]?.(
    event,
    {} as ComponentHandle<S>,
  );

describe("playback", () => {
  test("plays, loops at the end, and played from the end starts again", () => {
    const playback = new Playback({ duration: 1000 });
    playback.play();
    playback.tick(600);
    expect(playback.t).toBe(600);
    playback.tick(600);
    expect(playback.t).toBe(200);
    expect(playback.playing).toBe(true);
    const once = new Playback({ duration: 1000, loop: false });
    once.play();
    once.tick(1500);
    expect(once.t).toBe(1000);
    expect(once.playing).toBe(false);
    once.play();
    expect(once.t).toBe(0);
  });

  test("seeking and stepping pause it; steps go frame to frame, clamped", () => {
    const playback = new Playback();
    playback.load(400, [0, 100, 200, 300]);
    playback.play();
    playback.seek(150);
    expect(playback.playing).toBe(false);
    playback.step(1);
    expect(playback.t).toBe(200);
    playback.step(-5);
    expect(playback.t).toBe(0);
    playback.seek(9999);
    expect(playback.t).toBe(400);
  });

  test("following another clock keeps it playing, and every change is said", () => {
    const playback = new Playback({ duration: 1000 });
    const said: string[] = [];
    playback.onChange((t, playing) => said.push(`${String(t)} ${String(playing)}`));
    playback.play();
    playback.follow(250);
    playback.pause();
    expect(said).toEqual(["0 true", "250 true", "250 false"]);
  });

  test("a scrub bar seeks where it is pressed and dragged, and its keys step, page, end and play", () => {
    const playback = new Playback();
    playback.load(2000, [0, 500, 1000, 1500]);
    const bar = scrubber({
      id: "scrub",
      playback: playback,
      timeAt: (event) => event.point.x * 10,
      draw: () => {},
    });
    fire(bar, "down", event({}, 30));
    expect(playback.t).toBe(300);
    fire(bar, "drag", event({}, 120));
    expect(playback.t).toBe(1200);
    fire(bar, "keydown", event({ key: "ArrowLeft" }));
    expect(playback.t).toBe(500);
    fire(bar, "keydown", event({ key: "PageUp" }));
    expect(playback.t).toBe(1500);
    fire(bar, "keydown", event({ key: "End" }));
    expect(playback.t).toBe(2000);
    fire(bar, "keydown", event({ key: " " }));
    expect(playback.playing).toBe(true);
    expect(
      typeof bar.meta === "function" ? bar.meta({ t: 1234, duration: 2000, playing: true }) : null,
    ).toEqual({ role: "slider", label: "Time", value: 1.2 });
    const play = playButton({ id: "play", playback: playback, draw: () => {} });
    fire(play, "click", event());
    expect(playback.playing).toBe(false);
    expect(typeof play.meta === "function" ? play.meta({ playing: true }) : null).toEqual({
      role: "button",
      label: "Pause",
    });
  });
});
