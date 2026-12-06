import assert from "node:assert/strict";
import { expect, test } from "bun:test";
import { colorPairs, defaultPalette, fixedTheme } from "../src/theme";

function luminance(hex: string): number {
  const channel = (index: number): number => {
    const value = Number.parseInt(hex.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

function contrast(first: string, second: string): number {
  const levels = [luminance(first), luminance(second)];
  return (Math.max(...levels) + 0.05) / (Math.min(...levels) + 0.05);
}

const reference = await Bun.file(new URL("../../../docs/color-pairs.md", import.meta.url)).text();

const rows = [
  ...reference.matchAll(
    /^\| `(\w+)`\s*\|[^|]+\| `(#[A-F0-9]{6})` \/ `(#[A-F0-9]{6})` \(([\d.]+):1\)\s*\| `(#[A-F0-9]{6})` \/ `(#[A-F0-9]{6})` \(([\d.]+):1\)/gm,
  ),
];

test("the 32 published color pairs match the exports and meet 4.5:1", () => {
  for (const scheme of ["light", "dark"] as const) {
    const offset = scheme === "light" ? 2 : 5;
    const published: Record<string, { fg: string; bg: string }> = {};
    for (const row of rows) {
      const family = row[1];
      const ink = row[offset];
      const fill = row[offset + 1];
      assert(family && ink && fill);
      published[family] = { fg: ink, bg: fill };
    }
    expect(Object.keys(published)).toHaveLength(16);
    const palette: Readonly<Record<string, { fg: string; bg: string }>> = colorPairs[scheme];
    expect(palette).toEqual(published);
    for (const pair of Object.values(palette)) {
      expect(contrast(pair.fg, pair.bg)).toBeGreaterThanOrEqual(4.5);
    }
  }
});

test("a fixed host can supply a foreground alone or define its own pair", () => {
  const custom = { accent: "#115544", accentFill: "#eeeeee" };
  expect(fixedTheme(custom).colors()).toMatchObject(custom);
  expect(fixedTheme({ accent: custom.accent }).colors().accentFill).toBeUndefined();
});

test("control boundaries, icons, labels and state outlines contrast against their surfaces", () => {
  for (const scheme of ["light", "dark"] as const) {
    const { accent, hover, border, bg: background, panel, text, muted } = defaultPalette(scheme);
    for (const surface of [background, panel]) {
      expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(muted, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(border, surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(accent, surface)).toBeGreaterThanOrEqual(3);
      expect(contrast(hover, surface)).toBeGreaterThanOrEqual(3);
    }
  }
  const { panel } = defaultPalette("dark");
  expect(contrast(panel, "#FAFAF8")).toBeGreaterThanOrEqual(3);
  expect(contrast(panel, "#F7F7FC")).toBeGreaterThanOrEqual(3);
});
