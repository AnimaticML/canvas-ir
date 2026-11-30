// The lint half of the quality contract (docs/quality.md): type-aware rules, the size and shape limits, naming and
// import syntax, top-level spacing, and React's hooks and accessibility rules for TSX.
import js from "@eslint/js";
import stylistic from "@stylistic/eslint-plugin";
import type { Linter } from "eslint";
import { defineConfig } from "eslint/config";
import jsxA11y from "eslint-plugin-jsx-a11y";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";
import { localPlugin } from "./tools/eslint-rules/plugin";

// Established short names: coordinates, sizes, deltas, indices and time. Everything else says what it holds.
const SHORT_NAMES = [
  "x",
  "y",
  "z",
  "w",
  "h",
  "dx",
  "dy",
  "dz",
  "dt",
  "i",
  "j",
  "k",
  "n",
  "t",
  "id",
  "ok",
  "to",
  "at",
  "op",
];

const NAME_PATTERN = `^(?:${SHORT_NAMES.join("|")}|[A-Za-z][A-Za-z0-9_]{2,})$`;

const limits: Linter.RulesRecord = {
  "max-lines": ["error", { max: 300, skipBlankLines: true, skipComments: true }],
  "max-lines-per-function": [
    "error",
    { max: 40, skipBlankLines: true, skipComments: true, IIFEs: true },
  ],
  complexity: ["error", 8],
  "max-depth": ["error", 2],
  "max-nested-callbacks": ["error", 2],
  "max-params": ["error", 3],
};

const naming: Linter.RulesRecord = {
  "@typescript-eslint/naming-convention": [
    "error",
    {
      selector: "variableLike",
      format: ["camelCase", "PascalCase", "UPPER_CASE"],
      leadingUnderscore: "allow",
      custom: { regex: NAME_PATTERN, match: true },
    },
    { selector: "typeLike", format: ["PascalCase"] },
  ],
};

const syntax: Linter.RulesRecord = {
  eqeqeq: ["error", "always"],
  curly: ["error", "all"],
  "no-nested-ternary": "error",
  "@typescript-eslint/consistent-type-imports": [
    "error",
    { prefer: "type-imports", fixStyle: "separate-type-imports", disallowTypeAnnotations: true },
  ],
  "no-restricted-syntax": [
    "error",
    {
      selector: 'ImportSpecifier[importKind="type"]',
      message: "Use a top-level import type declaration.",
    },
    {
      selector:
        "CallExpression[callee.object.name=/^(test|it|describe)$/][callee.property.name='only']",
      message: "Do not commit focused tests.",
    },
  ],
  "@stylistic/lines-between-class-members": ["error", "always", { exceptAfterOverload: true }],
  "local/top-level-spacing": "error",
};

export default defineConfig(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      ".vendor/**",
      "**/.ar-cache/**",
      "tools/fixtures/**",
      "packages/pixel/corpus/**",
    ],
  },
  {
    linterOptions: { reportUnusedDisableDirectives: "error", reportUnusedInlineConfigs: "error" },
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [js.configs.recommended, tseslint.configs.strictTypeChecked],
    plugins: {
      "@stylistic": stylistic,
      local: localPlugin,
    },
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: { ...limits, ...naming, ...syntax },
  },
  {
    files: ["**/*.tsx", "packages/toolkit/src/react.ts"],
    extends: [reactHooks.configs.flat["recommended-latest"], jsxA11y.flatConfigs.strict],
  },
);
