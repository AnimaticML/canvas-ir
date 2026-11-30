// The lint formatter keeps every diagnostic as ESLint gave it and adds guidance only under the five mapped rules; the
// lint command fails on errors and on warnings.
import { expect, test } from "bun:test";
import type { ESLint, Linter } from "eslint";
import formatter from "../formatter";

const message = (ruleId: string | null, severity: 1 | 2): Linter.LintMessage => ({
  ruleId,
  severity,
  message: `broke ${String(ruleId)}`,
  line: 3,
  column: 7,
});

const format = (messages: Linter.LintMessage[]): string => {
  const result = { filePath: "/repo/a.ts", messages } as ESLint.LintResult;
  const out = formatter([result], {});
  if (typeof out !== "string") {
    throw new Error("The formatter is synchronous.");
  }
  return out;
};

const MAPPED = [
  "max-lines-per-function",
  "complexity",
  "max-depth",
  "max-nested-callbacks",
  "max-params",
];

test.each(MAPPED)("%s keeps its diagnostic and gains guidance", (rule) => {
  const [diagnostic, guidance] = format([message(rule, 2)])
    .trimEnd()
    .split("\n");
  expect(diagnostic).toBe(`/repo/a.ts:3:7 error ${rule} broke ${rule}`);
  expect(guidance).toStartWith("  Guidance: ");
  expect(guidance).toEndWith("See docs/code-style.md#function-design");
});

test("an unmapped rule, a warning and a fatal error are shown as given, without guidance", () => {
  const out = format([message("max-lines", 2), message("eqeqeq", 1), message(null, 2)]);
  expect(out).toBe(
    "/repo/a.ts:3:7 error max-lines broke max-lines\n/repo/a.ts:3:7 warning eqeqeq broke eqeqeq\n/repo/a.ts:3:7 error fatal broke null\n",
  );
});

const lint = (file: string, extra: string[] = []): { code: number; out: string } => {
  const run = Bun.spawnSync([
    "bunx",
    "eslint",
    "--no-ignore",
    "--suppressions-location",
    "tools/fixtures/no-suppressions.json",
    "--max-warnings",
    "0",
    "--format",
    "./tools/formatter.ts",
    ...extra,
    file,
  ]);
  return { code: run.exitCode, out: run.stdout.toString() };
};

test("the lint command prints guidance through the formatter and fails on an error", () => {
  const { code, out } = lint("tools/fixtures/lint/params.ts");
  expect(code).toBe(1);
  expect(out).toContain("tools/fixtures/lint/params.ts:1:");
  expect(out).toContain("max-params");
  expect(out).toContain("Guidance: Reconsider responsibilities");
});

test("the lint command succeeds with warning rules enabled and no findings", () => {
  const { code, out } = lint("tools/fixtures/lint/clean.ts", [
    "--rule",
    "no-console: warn",
    "--rule",
    "eqeqeq: warn",
  ]);
  expect(code).toBe(0);
  expect(out.trim()).toBe("");
});

test("the lint command fails on a warning", () => {
  const warned = lint("tools/fixtures/lint/complex.ts", ["--rule", "complexity: [warn, 8]"]);
  expect(warned.code).toBe(1);
  expect(warned.out).toContain("warning complexity");
});
