// The gate's machine-readable report: written as incomplete before the first stage, updated after each, and marked
// complete only when every expected stage passed.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Profile } from "./check-stages";

export type StageStatus = "passed" | "failed" | "spawn-failed" | "skipped";

export interface StageResult {
  readonly name: string;
  readonly status: StageStatus;
  readonly exitCode: number | null;
  readonly durationMs: number;
}

export interface Report {
  readonly profile: Profile;
  readonly commit: string;
  readonly dirty: boolean;
  readonly startedAt: string;
  readonly expected: readonly string[];
  readonly results: StageResult[];
  complete: boolean;
  passed: boolean;
}

const git = (args: string[]): string => {
  const run = Bun.spawnSync(["git", ...args]);
  return run.success ? run.stdout.toString().trim() : "unknown";
};

export const newReport = (profile: Profile, expected: readonly string[]): Report => ({
  profile,
  commit: git(["rev-parse", "HEAD"]),
  dirty: git(["status", "--porcelain"]) !== "",
  startedAt: new Date().toISOString(),
  expected,
  results: [],
  complete: false,
  passed: false,
});

export const writeReport = (path: string, report: Report): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(report, null, 2)}\n`);
};

/** Complete, and so passed, only when every expected stage ran and passed, in order. */
export const finish = (report: Report): void => {
  const ran = report.results.map((result) => result.name);
  const allRan =
    ran.length === report.expected.length && ran.every((name, i) => name === report.expected[i]);
  report.complete = allRan && report.results.every((result) => result.status === "passed");
  report.passed = report.complete;
};
