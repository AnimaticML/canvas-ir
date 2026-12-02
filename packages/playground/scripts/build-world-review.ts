const source = new URL("../src/world-review/", import.meta.url);

const destination = new URL("../dist/world-demos/", import.meta.url);

export async function buildWorldReview(): Promise<void> {
  const bundle = await Bun.build({
    entrypoints: [new URL("main.ts", source).pathname],
    target: "browser",
    minify: !process.env.NO_MINIFY,
  });
  const [script] = bundle.outputs;
  if (!bundle.success || !script) {
    throw new AggregateError(bundle.logs, "World demos build failed");
  }
  await Bun.write(new URL("review.js", destination), script);
  const files = [
    "index.html",
    "interview-3d.html",
    "document.html",
    "cinema.html",
    "observation.html",
    "review.css",
  ];
  await Promise.all(
    files.map((file) => Bun.write(new URL(file, destination), Bun.file(new URL(file, source)))),
  );
  console.log(`dist/world-demos/, ${String(Math.round(script.size / 1024))} KB script`);
}
