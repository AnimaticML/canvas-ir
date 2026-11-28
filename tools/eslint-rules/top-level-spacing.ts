// Top-level declarations are separated by a blank line, so a file reads as a list of named concepts. Imports may sit
// together, and a function's overload signatures stay with its implementation. ESLint's own padding rule cannot tell
// the top level from nested blocks or keep overload groups, so this rule looks only at `Program.body`.
import type { TSESLint, TSESTree } from "@typescript-eslint/utils";

type Statement = TSESTree.ProgramStatement;

const unwrap = (node: Statement): TSESTree.Node =>
  (node.type === "ExportNamedDeclaration" || node.type === "ExportDefaultDeclaration") &&
  node.declaration
    ? node.declaration
    : node;

const functionName = (node: Statement): string | null => {
  const inner = unwrap(node);
  if ((inner.type === "TSDeclareFunction" || inner.type === "FunctionDeclaration") && inner.id) {
    return inner.id.name;
  }
  return null;
};

const isOverloadPair = (before: Statement, after: Statement): boolean => {
  const name = functionName(before);
  return (
    name !== null && unwrap(before).type === "TSDeclareFunction" && functionName(after) === name
  );
};

const exempt = (before: Statement, after: Statement): boolean =>
  (before.type === "ImportDeclaration" && after.type === "ImportDeclaration") ||
  isOverloadPair(before, after);

export const topLevelSpacing: TSESLint.RuleModule<"blankLine"> = {
  meta: {
    type: "layout",
    docs: { description: "Require a blank line between top-level declarations" },
    messages: { blankLine: "Separate top-level declarations with a blank line." },
    schema: [],
    fixable: "whitespace",
  },
  defaultOptions: [],
  create(context) {
    const source = context.sourceCode;
    return {
      Program(program) {
        program.body.forEach((after, index) => {
          const before = program.body[index - 1];
          if (!before || exempt(before, after)) {
            return;
          }
          const gap = source.getTokensBetween(before, after, { includeComments: true });
          const next = gap[0] ?? after;
          if (next.loc.start.line - before.loc.end.line < 2) {
            context.report({
              node: after,
              messageId: "blankLine",
              fix: (fixer) => fixer.insertTextAfter(before, "\n"),
            });
          }
        });
      },
    };
  },
};
