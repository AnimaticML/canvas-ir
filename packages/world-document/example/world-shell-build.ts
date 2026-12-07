import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { openWorldSource, worldToJson } from "../src";
import { worldSchemaDefinition } from "../src/schema";

const pinnedShell = "84689be16c8aafbc5b9e60b6cf27c11924af4845";

const formatId = "runtime-world-interview";

const packageId = "canvas-ir-world-interview";

const releaseLimit = 768 * 1024;

const root = resolve(import.meta.dir, "../../..");

function commit(directory: string) {
  return execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8" }).trim();
}

function sha(bytes: string | Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex");
}

function html(version: string) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>World interview</title><link rel="stylesheet" href="./view.css"></head>
<body><main data-package-version="${version}"><h1>World interview</h1>
<canvas id="scene" width="400" height="220" aria-label="Interview scene"></canvas>
<p>Table position X: <output id="position"></output> m</p>
<p>Retained resource references: <span id="resources"></span></p>
<div id="editor" hidden><label>Table position X (m) <input id="offset" type="number" step="any"></label> <button id="apply" type="button">Move table</button></div><p id="status" role="status"></p>
</main><script type="module" src="./view.js"></script></body></html>`;
}

const stylesheet =
  "body{font:16px system-ui;color:#17232f;background:#f8fafb;margin:2rem} main{max-width:42rem;margin:auto} canvas{max-width:100%;background:#e9f3f1;border-radius:6px} input{width:7rem} input,button{font:inherit;padding:.35rem}";

async function bundle(shell: string, output: string, origin: string) {
  const sdk = resolve(shell, "packages/core/src/editor-sdk.ts");
  const view = resolve(import.meta.dir, "world-shell-view.ts");
  const entry = resolve(output, "entry.mjs");
  await Bun.write(
    entry,
    `import {connectEditor} from ${JSON.stringify(sdk)};
import {startWorld} from ${JSON.stringify(view)};
void startWorld(connectEditor, ${JSON.stringify(formatId)}, ${JSON.stringify(origin)}).catch(() => {
  document.getElementById('status').textContent = 'The World could not connect to Shell.';
});`,
  );
  const result = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    format: "esm",
    minify: true,
    plugins: [
      {
        name: "shell-codec",
        setup(builder) {
          builder.onResolve({ filter: /^ml-collab-codec$/ }, () => ({
            path: resolve(shell, "node_modules/ml-collab-codec/dist/index.js"),
          }));
        },
      },
    ],
  });
  if (!result.success || !result.outputs[0]) {
    throw new Error(result.logs.map((log) => log.message).join("\n"));
  }
  return Buffer.from(await result.outputs[0].arrayBuffer());
}

type ReleaseInput = { sourceCommit: string; initial: string; script: Buffer };

function releaseFiles(version: string, script: Buffer) {
  return [
    { path: "index.html", mediaType: "text/html", bytes: Buffer.from(html(version)) },
    { path: "view.js", mediaType: "text/javascript", bytes: script },
    { path: "view.css", mediaType: "text/css", bytes: Buffer.from(stylesheet) },
  ];
}

function release(input: ReleaseInput, version: string) {
  const schema = JSON.stringify({ ...worldSchemaDefinition, id: formatId });
  const files = releaseFiles(version, input.script);
  const hashes = files.map(({ path, mediaType, bytes }) => ({
    path,
    mediaType,
    sha256: sha(bytes),
  }));
  const manifest = JSON.stringify({ version: 1, assets: hashes });
  const identity = {
    schemaId: formatId,
    schemaVersion: worldSchemaDefinition.version,
    packageId,
    packageVersion: version,
    placement: "isolated",
    sha256: sha(manifest),
  };
  const descriptor = JSON.stringify({
    protocol: 1,
    formatId,
    label: "World interview",
    sourceCommit: input.sourceCommit,
    identity,
    schema,
    schemaSha256: sha(schema),
    initial: input.initial,
    entry: "index.html",
    manifest,
    assets: Object.fromEntries(files.map(({ path, bytes }) => [path, bytes.toString("base64")])),
  });
  return {
    descriptor,
    size: releaseSize(descriptor),
    hashes,
    schema: sha(schema),
    seed: sha(input.initial),
    manifest: identity.sha256,
  };
}

function releaseSize(descriptor: string) {
  const size = Buffer.byteLength(descriptor);
  if (size > releaseLimit) {
    throw new Error(
      `World release uses ${String(size)} bytes of the ${String(releaseLimit)}-byte limit.`,
    );
  }
  return size;
}

async function main() {
  const shell = resolve(process.argv[2] ?? "");
  const origin = process.argv[3] ?? "";
  if (commit(shell) !== pinnedShell || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin)) {
    throw new Error("Pass the pinned Shell checkout and its local HTTP origin.");
  }
  const output = resolve(root, "local-artifacts/shell-world");
  await mkdir(output, { recursive: true });
  const source = await Bun.file(resolve(import.meta.dir, "../fixtures/interview.world")).text();
  const world = openWorldSource(source);
  if (!world.ok) {
    throw new Error(JSON.stringify(world.diagnostics));
  }
  const script = await bundle(shell, output, origin);
  const initial = JSON.stringify(worldToJson(world.value).root);
  for (const version of ["1.0.0", "1.0.1"]) {
    const { descriptor, ...evidence } = release(
      { sourceCommit: commit(root), initial, script },
      version,
    );
    await Bun.write(resolve(output, `release-${version}.json`), descriptor);
    console.log(JSON.stringify({ version, rendererBytes: script.byteLength, ...evidence }));
  }
}

await main();
