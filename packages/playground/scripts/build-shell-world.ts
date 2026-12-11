import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { openWorldSource, worldToJson } from "@canvas-ir/world-document";
import { shellWorldDefinition } from "../src/world/shell-authoring";
import { openShellWorld } from "../src/world/shell-editor";

function hash(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function readArguments([shell, version, address, output]: readonly string[]) {
  if (!shell || !version || !address || !output || !/^\d+\.\d+\.\d+$/u.test(version)) {
    throw new Error("Pass SHELL_CHECKOUT VERSION SHELL_ORIGIN OUTPUT_DIRECTORY");
  }
  const origin = new URL(address);
  if (origin.origin !== address || !["http:", "https:"].includes(origin.protocol)) {
    throw new Error("Pass the exact Shell origin");
  }
  return { shell: resolve(shell), version, origin: origin.origin, output: resolve(output) };
}

const input = readArguments(process.argv.slice(2));

const editorExport = openShellWorld.name;

function gitCommit(cwd: string) {
  const result = Bun.spawnSync(["git", "rev-parse", "HEAD"], { cwd });
  if (result.exitCode !== 0) {
    throw new Error("Cannot identify a source commit");
  }
  return result.stdout.toString().trim();
}

async function scriptBytes(shell: string) {
  const scratch = await mkdtemp(join(tmpdir(), "canvas-ir-shell-editor-"));
  try {
    const entrypoint = join(scratch, "editor.ts");
    const editor = resolve(import.meta.dir, "../src/world/shell-editor.ts");
    const sdk = join(shell, "packages/core/src/editor-sdk.ts");
    await Bun.write(
      entrypoint,
      `import {${editorExport}} from ${JSON.stringify(editor)}; import {connectEditor} from ${JSON.stringify(sdk)}; await ${editorExport}(connectEditor);`,
    );
    const result = await Bun.build({ entrypoints: [entrypoint], target: "browser", minify: true });
    const output = result.outputs[0];
    if (!result.success || !output || result.outputs.length !== 1) {
      throw new AggregateError(result.logs, "World editor build failed");
    }
    return new Uint8Array(await output.arrayBuffer());
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function asset(path: string, mediaType: string, value: string | Uint8Array) {
  const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return { path, mediaType, bytes, size: bytes.length, sha256: hash(bytes) };
}

const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="shell-origin" content="${input.origin}"><meta name="viewport" content="width=device-width"><title>Canvas IR World</title><link rel="stylesheet" href="editor.css"><script type="module" src="editor.js"></script><body><header>Canvas IR World · ${input.version}</header></body></html>`;

const css =
  ":root{color-scheme:light dark;font:16px/1.5 system-ui}body{margin:1rem}svg,canvas{display:block;max-width:100%;height:auto}canvas{width:100%;max-width:960px;touch-action:none}label{display:inline-block;margin:0 .75rem .75rem 0}input,button,select{font:inherit;max-width:10rem}";

const assets = [
  asset("index.html", "text/html", html),
  asset("editor.css", "text/css", css),
  asset("editor.js", "text/javascript", await scriptBytes(input.shell)),
];

const manifest = JSON.stringify({
  version: 2,
  assets: assets.map(({ path, sha256, mediaType, size }) => ({ path, sha256, mediaType, size })),
});

const sourceCommit = gitCommit(import.meta.dir);

const schema = JSON.stringify(shellWorldDefinition);

const seed = openWorldSource(
  '<world id="new-world" version="3" space="3d"><entity id="stage" kind="table" position.x="0" position.y="0" /></world>',
);

if (!seed.ok) {
  throw new Error("Invalid new World seed");
}

const identity = {
  placement: "isolated",
  packageId: "canvas-ir-world",
  packageVersion: input.version,
  schemaId: shellWorldDefinition.id,
  schemaVersion: shellWorldDefinition.version,
  sha256: hash(manifest),
};

const descriptor = JSON.stringify({
  protocol: 2,
  sourceCommit,
  identity,
  formatId: identity.schemaId,
  label: "Canvas IR World",
  schema,
  schemaSha256: hash(schema),
  manifest,
  entry: "index.html",
  initial: JSON.stringify(worldToJson(seed.value).root),
});

await Promise.all([
  ...assets.map(({ path, bytes }) => Bun.write(join(input.output, path), bytes)),
  Bun.write(join(input.output, "release.json"), descriptor),
  Bun.write(
    join(input.output, "evidence.json"),
    JSON.stringify(
      {
        sourceCommit,
        shellCommit: gitCommit(input.shell),
        version: input.version,
        origin: input.origin,
        sha256: hash(descriptor),
      },
      null,
      2,
    ) + "\n",
  ),
]);
