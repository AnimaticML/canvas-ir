// The repo's own lint rules, as an ESLint plugin. typescript-eslint's rule type and ESLint's differ only in the
// deprecated context methods ESLint 9 removed, which these rules do not call.
import type { ESLint, Rule } from "eslint";
import { topLevelSpacing } from "./top-level-spacing";

export const localPlugin: ESLint.Plugin = {
  rules: { "top-level-spacing": topLevelSpacing as unknown as Rule.RuleModule },
};
