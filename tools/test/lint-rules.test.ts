// The real lint config over fixtures: a clean file has no problems, and each limit and syntax rule fires on a file
// written to break it.
import { expect, test } from "bun:test";
import { ESLint } from "eslint";

const eslint = new ESLint({ cwd: process.cwd(), ignore: false });

const rulesIn = async (fixture: string): Promise<string[]> => {
  const [result] = await eslint.lintFiles([`tools/fixtures/lint/${fixture}`]);
  return (result?.messages ?? []).map((message) => message.ruleId ?? "fatal");
};

const EXPECTED: ReadonlyArray<readonly [string, string]> = [
  ["long-function.ts", "max-lines-per-function"],
  ["long-file.ts", "max-lines"],
  ["complex.ts", "complexity"],
  ["deep.ts", "max-depth"],
  ["callbacks.ts", "max-nested-callbacks"],
  ["params.ts", "max-params"],
  ["inline-type-import.ts", "no-restricted-syntax"],
  ["short-name.ts", "@typescript-eslint/naming-convention"],
  ["spacing.ts", "local/top-level-spacing"],
];

test("a file within every rule has no problems, warnings or fatal errors", async () => {
  expect(await rulesIn("clean.ts")).toEqual([]);
});

test.each(EXPECTED)("%s breaks %s", async (fixture, rule) => {
  expect(await rulesIn(fixture)).toContain(rule);
});
