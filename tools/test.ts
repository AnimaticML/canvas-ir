// Runs a scope of Bun-native tests: `bun tools/test.ts unit|tooling|all`. See tools/test-scopes.ts.
import { filesOf, scopesOf } from "./test-scopes";

const args = process.argv.slice(2);
if (args.length !== 1) {
  console.error("Usage: bun tools/test.ts <unit|tooling|all>");
  process.exit(2);
}
const files = scopesOf(args[0]).flatMap((scope) => filesOf(scope, process.cwd()));

const run = Bun.spawn(["bun", "test", ...files.map((file) => `./${file}`)], {
  stdout: "inherit",
  stderr: "inherit",
});
process.exit(await run.exited);
