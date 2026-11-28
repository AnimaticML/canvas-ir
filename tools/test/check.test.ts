// The gate runner: stages run in order, the first failure stops it with that stage's exit code, later stages are
// recorded as skipped, a stage that cannot start fails, and the report claims a pass only when every stage passed.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runGate } from "../check";
import type { Spawn } from "../check";
import { newReport } from "../check-report";
import type { Report } from "../check-report";
import { profileOf, stagesOf, STAGES } from "../check-stages";

const PATH = "local-artifacts/check-report-test.json";

const stages = [
  { name: "one", command: ["one"] },
  { name: "two", command: ["two"] },
  { name: "three", command: ["three"] },
];

const gate = async (
  codes: Record<string, number | "throw">,
): Promise<{ exit: number; report: Report; ran: string[] }> => {
  const ran: string[] = [];
  const spawn: Spawn = async ([name = ""]) => {
    ran.push(name);
    await Promise.resolve();
    const code = codes[name] ?? 0;
    if (code === "throw") {
      throw new Error("no such command");
    }
    return code;
  };
  const report = newReport(
    "full",
    stages.map((stage) => stage.name),
  );
  const exit = await runGate(stages, report, { spawn, path: PATH });
  return { exit, report, ran };
};

test("every stage passing completes the report as passed", async () => {
  const { exit, report, ran } = await gate({});
  expect(exit).toBe(0);
  expect(ran).toEqual(["one", "two", "three"]);
  expect(report.complete && report.passed).toBe(true);
});

test("the first failure stops the gate with its exit code and skips the rest", async () => {
  const { exit, report, ran } = await gate({ two: 3 });
  expect(exit).toBe(3);
  expect(ran).toEqual(["one", "two"]);
  expect(report.results.map((result) => result.status)).toEqual(["passed", "failed", "skipped"]);
  expect(report.complete || report.passed).toBe(false);
});

test("a stage that cannot start fails the gate", async () => {
  const { exit, report } = await gate({ one: "throw" });
  expect(exit).toBe(1);
  expect(report.results[0]?.status).toBe("spawn-failed");
  expect(report.passed).toBe(false);
});

test("the report on disk is incomplete while a stage runs", async () => {
  const seen: boolean[] = [];
  const spawn: Spawn = async () => {
    seen.push((JSON.parse(readFileSync(PATH, "utf8")) as Report).complete);
    return Promise.resolve(0);
  };
  await runGate(stages, newReport("full", ["one", "two", "three"]), { spawn, path: PATH });
  expect(seen).toEqual([false, false, false]);
  expect((JSON.parse(readFileSync(PATH, "utf8")) as Report).complete).toBe(true);
});

test("the core profile leaves out only the browser stage, and unknown arguments are refused", () => {
  expect(profileOf([])).toBe("full");
  expect(profileOf(["--core"])).toBe("core");
  expect(() => profileOf(["--fast"])).toThrow("Unknown arguments");
  expect(() => profileOf(["--core", "extra"])).toThrow("Unknown arguments");
  const core = stagesOf("core").map((stage) => stage.name);
  expect(core).toEqual(
    STAGES.filter((stage) => stage.name !== "browser").map((stage) => stage.name),
  );
});
