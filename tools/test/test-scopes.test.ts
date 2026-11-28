import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { filesOf, scopesOf } from "../test-scopes";

test("all names every scope; an unknown or missing scope is refused", () => {
  expect(scopesOf("all")).toEqual(["unit", "tooling"]);
  expect(scopesOf("unit")).toEqual(["unit"]);
  expect(() => scopesOf("units")).toThrow("Unknown test scope");
  expect(() => scopesOf(undefined)).toThrow("Unknown test scope");
});

test("each scope finds its files, sorted and once each", () => {
  const unit = filesOf("unit", process.cwd());
  expect(unit).toContain("packages/core/test/canvas.test.ts");
  expect(unit).toEqual([...new Set(unit)].sort());
  expect(filesOf("tooling", process.cwd())).toContain("tools/test/test-scopes.test.ts");
});

test("a scope that finds no files fails", () => {
  const empty = mkdtempSync(join(tmpdir(), "scopes-"));
  expect(() => filesOf("unit", empty)).toThrow("found no test files");
});
