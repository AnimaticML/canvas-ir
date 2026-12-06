// Builds the examples, opens them in Chromium and drives them as a person would: the cards example and its controls
// card, the board example and taking it off the page, and the board in React. Run with
// `bun run --cwd packages/toolkit check`.
import { chromium } from "playwright-core";
import { checkBoard } from "./check-board";
import { checkCards } from "./check-cards";
import { checkControls } from "./check-controls";
import { checkDispose } from "./check-dispose";
import { expectations } from "./check-harness";
import { checkReact } from "./check-react";
import { checkTheme } from "./check-theme";

const out = new URL("./dist/", import.meta.url).pathname;

const built = await Bun.build({
  entrypoints: ["./index.html", "./board.html", "./react.html"].map(
    (page) => new URL(page, import.meta.url).pathname,
  ),
  outdir: out,
  minify: false,
});

if (!built.success) {
  throw new AggregateError(built.logs, "build failed");
}

const server = Bun.serve({
  port: 0,
  fetch: async (request) => {
    const path = new URL(request.url).pathname;
    const file = Bun.file(out + (path === "/" ? "index.html" : path.slice(1)));
    return (await file.exists()) ? new Response(file) : new Response("", { status: 404 });
  },
});

const executablePath = process.env["CHROMIUM_PATH"];

const browser = await chromium.launch(executablePath ? { executablePath } : {});

const page = await browser.newPage({ viewport: { width: 900, height: 600 } });

const errors: string[] = [];

page.on("pageerror", (error) => errors.push(String(error)));

const { expect, failures } = expectations();

const check = { page, origin: `http://localhost:${String(server.port)}`, expect };

for (const part of [checkCards, checkControls, checkBoard, checkTheme, checkDispose, checkReact]) {
  await part(check);
}

expect(errors.length === 0, `no page errors${errors.length ? `: ${errors.join("; ")}` : ""}`);

await browser.close();

await server.stop();

if (failures.length) {
  process.exit(1);
}
