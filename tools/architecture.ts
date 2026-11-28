// Checks the dependency rules (tools/architecture-rules.ts) over every package, on the runtime graph and again with
// type-only imports, writing both graphs as JSON for the report. Exits non-zero on any violation.
import { cruise } from "dependency-cruiser";
import type { ICruiseResult, IViolation } from "dependency-cruiser";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { crossesPackages, forbidden } from "./architecture-rules";

const ROOTS = ["packages"];

const OUT = "local-artifacts/architecture";

const graph = async (root: string, types: boolean): Promise<ICruiseResult> => {
  const result = await cruise(ROOTS, {
    baseDir: resolve(root),
    validate: true,
    ruleSet: { forbidden },
    tsPreCompilationDeps: types,
    tsConfig: { fileName: resolve(import.meta.dir, "../tsconfig.base.json") },
    exclude: { path: "(node_modules|/dist/|\\.ar-cache)" },
    doNotFollow: { path: "node_modules" },
    combinedDependencies: true,
    enhancedResolveOptions: {
      exportsFields: ["exports"],
      conditionNames: ["import", "types", "default"],
    },
  });
  if (typeof result.output === "string") {
    throw new Error(`dependency-cruiser returned text instead of a result: ${result.output}`);
  }
  return result.output;
};

const describe = (violation: IViolation): string =>
  `${violation.rule.name}: ${violation.from} → ${violation.to}`;

const relativeAcross = (result: ICruiseResult): string[] =>
  result.modules.flatMap((source) =>
    source.dependencies
      .filter((dep) => crossesPackages(source.source, dep.module, dep.resolved))
      .map((dep) => `no-relative-across-packages: ${source.source} → ${dep.resolved}`),
  );

/** The violations under `root` (the repo by default), saving both graphs to `out`. */
export const checkArchitecture = async (root = ".", out = OUT): Promise<string[]> => {
  mkdirSync(out, { recursive: true });
  const problems: string[] = [];
  for (const types of [false, true]) {
    const result = await graph(root, types);
    writeFileSync(`${out}/graph-${types ? "with-types" : "runtime"}.json`, JSON.stringify(result));
    const label = types ? "with types" : "runtime";
    problems.push(
      ...result.summary.violations.map((violation) => `${label} ${describe(violation)}`),
    );
    problems.push(...relativeAcross(result).map((line) => `${label} ${line}`));
  }
  return [...new Set(problems)];
};

if (import.meta.main) {
  const problems = await checkArchitecture();
  for (const line of problems) {
    console.error(line);
  }
  console.log(`architecture: ${String(problems.length)} violation(s)`);
  process.exitCode = problems.length > 0 ? 1 : 0;
}
