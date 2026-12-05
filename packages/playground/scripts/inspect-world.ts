import { listBoardSamples, openBoardLayout, readBoardComponent } from "../src/world/board-layout";

const args = Bun.argv.slice(2);

const works = args[0] === "--works";

const [path, ...extra] = works ? args.slice(1) : args;

if (!path || path.startsWith("--") || extra.length > 0) {
  console.error("Usage: bun packages/playground/scripts/inspect-world.ts [--works] <file.world>");
  process.exitCode = 1;
} else {
  try {
    const layout = openBoardLayout(await Bun.file(path).text());
    const inventory = works
      ? Object.values(layout.works)
      : listBoardSamples(layout).map((id) => readBoardComponent(layout, id));
    console.log(JSON.stringify(inventory, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
