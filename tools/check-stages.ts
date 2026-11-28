// The stages of the full gate, in order (docs/quality.md#the-gate). `core` leaves out the browser stage.

export interface Stage {
  readonly name: string;
  readonly command: readonly string[];
  /** Runs in a browser; left out of the core profile. */
  readonly browser?: boolean;
}

export const STAGES: readonly Stage[] = [
  { name: "install", command: ["bun", "install", "--frozen-lockfile"] },
  { name: "typecheck", command: ["bun", "run", "typecheck"] },
  { name: "lint", command: ["bun", "run", "lint"] },
  { name: "architecture", command: ["bun", "run", "architecture"] },
  { name: "unused", command: ["bun", "run", "unused"] },
  { name: "format", command: ["bun", "run", "format:check"] },
  { name: "test", command: ["bun", "tools/test.ts", "all"] },
  { name: "browser", command: ["bun", "run", "test:browser"], browser: true },
  { name: "build", command: ["bun", "run", "build:bundle"] },
];

export type Profile = "full" | "core";

/** The profile the arguments ask for; anything but nothing or `--core` is refused. */
export const profileOf = (args: readonly string[]): Profile => {
  if (args.length === 0) {
    return "full";
  }
  if (args.length === 1 && args[0] === "--core") {
    return "core";
  }
  throw new Error(
    `Unknown arguments: ${args.join(" ")}. Use no arguments for the full gate or --core.`,
  );
};

export const stagesOf = (profile: Profile): Stage[] =>
  STAGES.filter((stage) => profile === "full" || stage.browser !== true);
