// The full gate: `bun run check` (every stage) or `bun run check:core` (all but the browser stage). Stages run one at
// a time with their own output; the first failure stops the gate with that stage's exit code, and the later stages are
// recorded as skipped. The report is at local-artifacts/check-report.json.
import { finish, newReport, writeReport } from "./check-report";
import type { Report, StageResult } from "./check-report";
import { profileOf, stagesOf } from "./check-stages";
import type { Stage } from "./check-stages";

export type Spawn = (command: readonly string[]) => Promise<number>;

const spawnInherited: Spawn = async (command) =>
  Bun.spawn([...command], { stdout: "inherit", stderr: "inherit", stdin: "inherit" }).exited;

const runStage = async (stage: Stage, spawn: Spawn): Promise<StageResult> => {
  const started = performance.now();
  const durationMs = (): number => Math.round(performance.now() - started);
  try {
    const exitCode = await spawn(stage.command);
    return {
      name: stage.name,
      status: exitCode === 0 ? "passed" : "failed",
      exitCode,
      durationMs: durationMs(),
    };
  } catch {
    return { name: stage.name, status: "spawn-failed", exitCode: null, durationMs: durationMs() };
  }
};

const skip = (stage: Stage): StageResult => ({
  name: stage.name,
  status: "skipped",
  exitCode: null,
  durationMs: 0,
});

/** Runs the stages in order into the report, stopping at the first failure. Returns the exit code to leave with. */
export const runGate = async (
  stages: readonly Stage[],
  report: Report,
  options: { spawn: Spawn; path: string },
): Promise<number> => {
  writeReport(options.path, report);
  let exit = 0;
  for (const stage of stages) {
    const result = exit === 0 ? await runStage(stage, options.spawn) : skip(stage);
    report.results.push(result);
    if (exit === 0 && result.status !== "passed") {
      exit = result.exitCode ?? 1;
    }
    writeReport(options.path, report);
  }
  finish(report);
  writeReport(options.path, report);
  return exit;
};

if (import.meta.main) {
  const profile = profileOf(process.argv.slice(2));
  const stages = stagesOf(profile);
  const report = newReport(
    profile,
    stages.map((stage) => stage.name),
  );
  const path = "local-artifacts/check-report.json";
  const exit = await runGate(stages, report, { spawn: spawnInherited, path });
  console.log(`check (${profile}): ${report.passed ? "passed" : "FAILED"}; report in ${path}`);
  process.exit(exit);
}
