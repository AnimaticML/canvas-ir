import { afterAll, describe, it } from "bun:test";
import { RuleTester } from "@typescript-eslint/rule-tester";
import { topLevelSpacing } from "../eslint-rules/top-level-spacing";

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;

const tester = new RuleTester();

tester.run("top-level-spacing", topLevelSpacing, {
  valid: [
    'import { a } from "a";\nimport { b } from "b";\n\nexport const c = a + b;\n',
    "export function pick(x: string): string;\nexport function pick(x: number): number;\nexport function pick(x: unknown) {\n  return x;\n}\n",
    "const a = 1;\n\n// About b.\nconst b = 2;\n",
    "RuleTester.it = it;\nRuleTester.describe = describe;\n",
    "export const f = () => {\n  const a = 1;\n  const b = 2;\n  return a + b;\n};\n",
  ],
  invalid: [
    {
      code: "const a = 1;\nconst b = 2;\n",
      output: "const a = 1;\n\nconst b = 2;\n",
      errors: [{ messageId: "blankLine" }],
    },
    {
      code: 'import { a } from "a";\nexport const b = a;\n',
      output: 'import { a } from "a";\n\nexport const b = a;\n',
      errors: [{ messageId: "blankLine" }],
    },
    {
      code: "export function one(): void {}\nexport function two(): void {}\n",
      output: "export function one(): void {}\n\nexport function two(): void {}\n",
      errors: [{ messageId: "blankLine" }],
    },
  ],
});
