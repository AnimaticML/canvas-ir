// Which native test files each scope runs. Scopes are named, unknown names fail, and a scope that finds nothing fails,
// so a moved or renamed suite cannot drop out of the gate unnoticed (docs/quality.md#tests).

export const SCOPES = {
  unit: ["packages/*/test/**/*.test.ts"],
  tooling: ["tools/test/**/*.test.ts"],
} as const;

export type Scope = keyof typeof SCOPES;

const isScope = (name: string): name is Scope => Object.hasOwn(SCOPES, name);

/** The scopes an argument names: one scope, or `all` for every native scope. */
export const scopesOf = (argument: string | undefined): Scope[] => {
  if (argument === "all") {
    return Object.keys(SCOPES).filter(isScope);
  }
  if (argument === undefined || !isScope(argument)) {
    throw new Error(
      `Unknown test scope "${String(argument)}"; use ${Object.keys(SCOPES).join(", ")} or all.`,
    );
  }
  return [argument];
};

/** The files a scope's patterns match under `root`, sorted, each once. Throws when there are none. */
export const filesOf = (scope: Scope, root: string): string[] => {
  const files = new Set<string>();
  for (const pattern of SCOPES[scope]) {
    for (const file of new Bun.Glob(pattern).scanSync({ cwd: root })) {
      files.add(file);
    }
  }
  if (files.size === 0) {
    throw new Error(`Test scope "${scope}" found no test files.`);
  }
  return [...files].sort();
};
