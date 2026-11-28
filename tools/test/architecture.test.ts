// The dependency rules over two small trees: one that keeps them and one that breaks each.
import { expect, test } from "bun:test";
import { checkArchitecture } from "../architecture";
import { crossesPackages } from "../architecture-rules";

const OUT = "local-artifacts/architecture-fixtures";

test("a tree that keeps the rules has no violations", async () => {
  expect(await checkArchitecture("tools/fixtures/architecture/clean", OUT)).toEqual([]);
});

test("cycles, a reach into another package, a layer break and shipped code using tests all fail", async () => {
  const rules = (await checkArchitecture("tools/fixtures/architecture/broken", OUT)).map(
    (line) => line.split(":")[0],
  );
  for (const rule of [
    "runtime no-circular",
    "runtime no-relative-across-packages",
    "runtime layer-core",
    "runtime production-not-to-tooling",
  ]) {
    expect(rules).toContain(rule);
  }
});

test("only a relative import that leaves its package crosses packages", () => {
  expect(
    crossesPackages("packages/core/src/a.ts", "../../toolkit/src/y", "packages/toolkit/src/y.ts"),
  ).toBe(true);
  expect(crossesPackages("packages/core/src/a.ts", "./b", "packages/core/src/b.ts")).toBe(false);
  expect(
    crossesPackages("packages/toolkit/src/a.ts", "canvas-ir", "packages/core/src/index.ts"),
  ).toBe(false);
});
