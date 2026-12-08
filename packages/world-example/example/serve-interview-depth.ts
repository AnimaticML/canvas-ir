const bundle = await Bun.build({
  entrypoints: [new URL("./interview-depth.ts", import.meta.url).pathname],
  target: "browser",
});

const [script] = bundle.outputs;
if (!bundle.success || !script) {
  throw new Error(bundle.logs.map(({ message }) => message).join("\n"));
}

const page = Bun.file(new URL("./interview-depth.html", import.meta.url));

const fixture = Bun.file(new URL("../../world-document/fixtures/interview.world", import.meta.url));

const sequence = Bun.file(new URL("../fixtures/interview.sequence", import.meta.url));

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: Number(Bun.argv[2] ?? 3000),
  routes: {
    "/": () => new Response(page),
    "/interview-depth.js": () =>
      new Response(script, { headers: { "Content-Type": "text/javascript" } }),
    "/interview.world": () => new Response(fixture),
    "/interview.sequence": () => new Response(sequence),
  },
});
console.log(server.url.href);
