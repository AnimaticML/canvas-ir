import { listBoardSamples, openBoardLayout, readBoardComponent } from "../src/world/board-layout";

const [path, ...extra] = Bun.argv.slice(2);

if (!path || extra.length > 0) {
  console.error("Usage: bun packages/playground/scripts/inspect-world.ts <file.world>");
  process.exitCode = 1;
} else {
  try {
    const layout = openBoardLayout(await Bun.file(path).text());
    const samples = listBoardSamples(layout).map((id) => readBoardComponent(layout, id));
    console.log(JSON.stringify(samples, null, 2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
