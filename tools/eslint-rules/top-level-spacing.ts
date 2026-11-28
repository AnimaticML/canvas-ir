// Top-level declarations are separated by a blank line, so a file reads as a list of named concepts. Imports may sit
// together, and a function's overload signatures stay with its implementation. ESLint's own padding rule cannot tell
// the top level from nested blocks or keep overload groups, so this rule looks only at `Program.body`.
import { AST_NODE_TYPES } from "@typescript-eslint/utils";
import type { TSESLint, TSESTree } from "@typescript-eslint/utils";

type Statement = TSESTree.ProgramStatement;

const DECLARATIONS = new Set<string>([
  AST_NODE_TYPES.VariableDeclaration,
  AST_NODE_TYPES.FunctionDeclaration,
  AST_NODE_TYPES.TSDeclareFunction,
  AST_NODE_TYPES.ClassDeclaration,
  AST_NODE_TYPES.TSInterfaceDeclaration,
  AST_NODE_TYPES.TSTypeAliasDeclaration,
  AST_NODE_TYPES.TSEnumDeclaration,
  AST_NODE_TYPES.TSModuleDeclaration,
  AST_NODE_TYPES.ImportDeclaration,
  AST_NODE_TYPES.ExportAllDeclaration,
  AST_NODE_TYPES.ExportNamedDeclaration,
  AST_NODE_TYPES.ExportDefaultDeclaration,
]);

const unwrap = (node: Statement): TSESTree.Node => {
  const exported =
    node.type === AST_NODE_TYPES.ExportNamedDeclaration ||
    node.type === AST_NODE_TYPES.ExportDefaultDeclaration;
  return exported && node.declaration ? node.declaration : node;
};

const overloadName = (node: Statement): string | null => {
  const inner = unwrap(node);
  const isFunction =
    inner.type === AST_NODE_TYPES.TSDeclareFunction ||
    inner.type === AST_NODE_TYPES.FunctionDeclaration;
  return isFunction && inner.id ? inner.id.name : null;
};

const isOverloadPair = (before: Statement, after: Statement): boolean => {
  const name = overloadName(before);
  return (
    name !== null &&
    unwrap(before).type === AST_NODE_TYPES.TSDeclareFunction &&
    overloadName(after) === name
  );
};

const isImport = (node: Statement): boolean => node.type === AST_NODE_TYPES.ImportDeclaration;

/** Only two declarations side by side need the line, and not two imports or an overload group. */
const needsLine = (before: Statement, after: Statement): boolean =>
  DECLARATIONS.has(before.type) &&
  DECLARATIONS.has(after.type) &&
  !(isImport(before) && isImport(after)) &&
  !isOverloadPair(before, after);

export const topLevelSpacing: TSESLint.RuleModule<"blankLine"> = {
  meta: {
    type: "layout",
    docs: { description: "Require a blank line between top-level declarations" },
    messages: { blankLine: "Separate top-level declarations with a blank line." },
    schema: [],
    fixable: "whitespace",
    defaultOptions: [],
  },
  create(context) {
    const source = context.sourceCode;
    return {
      Program(program) {
        program.body.forEach((after, index) => {
          const before = program.body[index - 1];
          if (!before || !needsLine(before, after)) {
            return;
          }
          const next =
            source.getTokensBetween(before, after, { includeComments: true })[0] ?? after;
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
