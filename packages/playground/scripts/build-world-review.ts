const source = new URL("../src/world-review/", import.meta.url);

const destination = new URL("../dist/world-demos/", import.meta.url);

async function bundlePage(entry: string, output: string): Promise<void> {
  const bundle = await Bun.build({
    entrypoints: [new URL(entry, source).pathname],
    target: "browser",
    minify: !process.env.NO_MINIFY,
  });
  const [script] = bundle.outputs;
  if (!bundle.success || !script) {
    throw new AggregateError(bundle.logs, "World demos build failed");
  }
  await Bun.write(new URL(output, destination), script);
  console.log(`dist/world-demos/${output}, ${String(Math.round(script.size / 1024))} KB`);
}

export async function buildWorldReview(): Promise<void> {
  await Promise.all([bundlePage("main.ts", "review.js"), bundlePage("play-main.ts", "play.js")]);
  const files = [
    "index.html",
    "interview-3d.html",
    "document.html",
    "cinema.html",
    "observation.html",
    "play.html",
    "review.css",
  ];
  await Promise.all(
    files.map((file) => Bun.write(new URL(file, destination), Bun.file(new URL(file, source)))),
  );
}
