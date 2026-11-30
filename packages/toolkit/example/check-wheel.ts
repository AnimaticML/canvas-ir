// Checks the wheel classifier and gesture against real WheelEvents in Chromium, Firefox and WebKit. Run with
// `bun run example/check-wheel.ts` from packages/toolkit.
import { chromium, firefox, webkit } from "playwright-core";
import type { BrowserType } from "playwright-core";
import type { WheelDelta } from "../src/wheel";
import type * as Probe from "./wheel-probe";
import type { WheelCase } from "./wheel-probe";

const built = await Bun.build({
  entrypoints: [new URL("./wheel-probe.ts", import.meta.url).pathname],
  target: "browser",
  format: "esm",
});

const bundle = built.outputs[0];

if (!built.success || !bundle) {
  throw new AggregateError(built.logs, "build failed");
}

const moduleUrl = `data:text/javascript;base64,${Buffer.from(await bundle.text()).toString("base64")}`;

const vertical = (values: number[]): WheelDelta[] =>
  values.map((deltaY) => ({ deltaX: 0, deltaY }));

const notches = (step: number): WheelCase[] => [
  {
    name: `repeated notches at ${String(step)}`,
    samples: vertical([step, step, -step]),
    source: "mouse",
  },
  {
    name: `coalesced notches at ${String(step)}`,
    samples: vertical([step * 3, -step * 2, step * 4]),
    source: "mouse",
  },
];

const fixtures: WheelCase[] = [
  ...[53.25, 70, 99, 100, 120, 144, 240].flatMap(notches),
  { name: "single overlapping delta", samples: vertical([120]), source: "ambiguous" },
  { name: "two overlapping deltas", samples: vertical([120, 240]), source: "ambiguous" },
  { name: "zero deltas", samples: vertical([0, 0, 0]), source: "ambiguous" },
  { name: "small vertical multiples", samples: vertical([2, 4, 6]), source: "trackpad" },
  { name: "horizontal pan", samples: [{ deltaX: 8, deltaY: 0 }], source: "trackpad" },
  {
    name: "slow vertical pan",
    samples: vertical([0.5, 1.8, 2.1, 4.9, 4.1, 3.3, 1.7]),
    source: "trackpad",
  },
  {
    name: "fast vertical pan crossing a mouse notch",
    samples: vertical([18, 47, 120, 184, 92, 33]),
    source: "trackpad",
  },
];

/** Runs the probe in one engine; gives what failed there. */
const checkEngine = async (engine: BrowserType): Promise<string[]> => {
  const name = engine.name();
  const executablePath = name === "chromium" ? process.env["CHROMIUM_PATH"] : undefined;
  const browser = await engine.launch({
    timeout: 20_000,
    ...(executablePath ? { executablePath } : {}),
  });
  try {
    const page = await browser.newPage();
    const mismatches = await page.evaluate(
      async ({ cases, url }) => {
        const probe = (await import(url)) as typeof Probe;
        return probe.probeWheel(cases);
      },
      { cases: fixtures, url: moduleUrl },
    );
    if (!mismatches.length) {
      console.log(`${name} ${browser.version()}: ${String(fixtures.length + 2)} cases passed`);
    }
    return mismatches.map((error) => `${name}: ${error}`);
  } finally {
    await browser.close();
  }
};

const failures: string[] = [];

for (const engine of [chromium, firefox, webkit]) {
  const found = await checkEngine(engine).catch((error: unknown) => [
    `${engine.name()}: ${String(error)}`,
  ]);
  failures.push(...found);
}

if (failures.length) {
  throw new Error(failures.join("\n"));
}
