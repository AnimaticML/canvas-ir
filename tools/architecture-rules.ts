// The repo's dependency rules for dependency-cruiser: no cycles, nothing unresolved, packages reach each other only
// through their declared names and exports, and the libraries keep to their layers (docs/quality.md#architecture).
import type { IForbiddenRuleType } from "dependency-cruiser";

// What each workspace package may import from the others. The playground is the composition root; nothing imports it.
const LAYERS: Readonly<Record<string, readonly string[]>> = {
  core: [],
  motion: [],
  "world-document": ["core"],
  runtime: ["core", "physics"],
  observation: ["core"],
  "world-example": ["core", "physics", "runtime", "observation", "world-document", "three"],
  rooms: ["world-example", "world-document"],
  text: ["core"],
  vectorize: ["core"],
  physics: ["core"],
  three: ["core"],
  babylon: ["core"],
  toolkit: ["core"],
  pixel: ["core", "text", "vectorize"],
  playground: [
    "core",
    "text",
    "vectorize",
    "physics",
    "three",
    "babylon",
    "toolkit",
    "motion",
    "rooms",
    "world-document",
    "world-example",
    "runtime",
    "observation",
  ],
};

const PACKAGES = Object.keys(LAYERS);

const layerRule = (name: string): IForbiddenRuleType => {
  const allowed = new Set([name, ...(LAYERS[name] ?? [])]);
  const others = PACKAGES.filter((other) => !allowed.has(other));
  return {
    name: `layer-${name}`,
    comment: `${name} may import only ${[...allowed].join(", ")}`,
    severity: "error",
    from: { path: `^packages/${name}/` },
    to: { path: `^packages/(${others.join("|")})/` },
  };
};

const general: IForbiddenRuleType[] = [
  {
    name: "no-circular",
    severity: "error",
    from: {},
    to: { circular: true },
  },
  {
    name: "not-to-unresolvable",
    severity: "error",
    from: {},
    to: { couldNotResolve: true },
  },
  {
    name: "no-undeclared-package",
    comment: "A package imports only what its package.json declares",
    severity: "error",
    from: { path: "^packages/" },
    to: { dependencyTypes: ["npm-no-pkg", "npm-unknown"] },
  },
  {
    name: "production-not-to-tooling",
    comment:
      "Shipped source does not import tests, examples, benches or scripts; pixel is itself a test harness",
    severity: "error",
    from: { path: "^packages/[^/]+/src/", pathNot: "^packages/pixel/" },
    to: { path: "^(tools/|packages/[^/]+/(test|example|bench|scripts)/)" },
  },
];

export const forbidden: IForbiddenRuleType[] = [...general, ...PACKAGES.map(layerRule)];

const packageOf = (path: string): string | undefined => /^packages\/([^/]+)\//.exec(path)?.[1];

/** A relative import that leaves its package: another package is imported by its name, through its exports. */
export const crossesPackages = (from: string, specifier: string, resolved: string): boolean =>
  specifier.startsWith(".") &&
  packageOf(from) !== undefined &&
  packageOf(from) !== packageOf(resolved);
