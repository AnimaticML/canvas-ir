// Checks a deployed site: the motion lab is served with its Room controls, and two peers who join one room see each
// other, learn the server's clock and pass a message. `bun scripts/smoke.ts https://<host>`; exits non-zero on failure.
export {};

const site = process.argv[2];
if (!site) {
  throw new Error("Pass the site's origin, such as https://example.workers.dev");
}

const page = await fetch(new URL("/motion.html", site));

const html = await page.text();

console.log(
  `motion.html: ${String(page.status)}, Room controls ${html.includes('id="join"') ? "present" : "missing"}`,
);

const room = `smoke-${String(Date.now())}`;

const join = (name: string): Promise<{ socket: WebSocket; got: Record<string, unknown>[] }> =>
  new Promise((resolve, reject) => {
    const url = new URL(`/rooms/${room}?name=${name}&role=camera`, site);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(url);
    const got: Record<string, unknown>[] = [];
    socket.onmessage = (event) =>
      got.push(JSON.parse(String(event.data)) as Record<string, unknown>);
    socket.onopen = () => {
      resolve({ socket, got });
    };
    socket.onerror = () => {
      reject(new Error(`${name} could not open ${url.toString()}`));
    };
  });

const settle = (wait: number) => new Promise((done) => setTimeout(done, wait));

const left = await join("left");
await settle(500);
const right = await join("right");
await settle(500);
left.socket.send(JSON.stringify({ type: "ping", sent: Date.now() }));
right.socket.send(JSON.stringify({ type: "send", data: { hello: 1 } }));
await settle(1000);
const kinds = (got: Record<string, unknown>[]) => got.map((message) => message.type).join(", ");
console.log(`left heard: ${kinds(left.got)}`);
console.log(`right heard: ${kinds(right.got)}`);
left.socket.close();
right.socket.close();
const ok =
  html.includes('id="join"') &&
  ["welcome", "joined", "pong", "message"].every((kind) =>
    left.got.some((message) => message.type === kind),
  );
console.log(ok ? "rooms work" : "rooms FAILED");
process.exit(ok ? 0 : 1);
