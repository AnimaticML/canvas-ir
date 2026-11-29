# Rooms

`packages/rooms` puts the playground on Cloudflare Workers and adds rooms: `/rooms/<name>` opened as a WebSocket joins
that room, one Durable Object per room. It is what lets two cameras on different devices record against one clock.

## Joining

`wss://<host>/rooms/<name>?name=<label>&role=<camera|viewer>`. The room answers with `welcome` (your id and who is
already there), then tells you `joined` and `left` as people come and go.

## Messages

- `{type: "ping", sent}` is answered with `{type: "pong", sent, server}`: the server's clock when it answered.
- `{type: "send", data, to?}` reaches everyone else in the room, or only the peer `to`, as
  `{type: "message", from, data, server}`.

Anything else is answered with `{type: "error", reason}`. The answers are pure functions in `src/protocol.ts`; the Durable
Object in `src/worker.ts` only carries them, keeping each peer on its socket so the room can hibernate between messages.

## One clock

`estimate(samples)` (`src/clock.ts`) turns pings into the offset from a device's clock to the server's: each ping's
server stamp less the midpoint of its round trip, the median over the quickest quarter. Its accuracy is about half the
quickest round trip. Two devices that each add their offset share the server's clock.

## Deploying

`.github/workflows/cloudflare.yml` builds the playground and runs `wrangler deploy` in `packages/rooms` on each push to
main. It needs the repository secrets `CLOUDFLARE_API_TOKEN` (Workers Scripts edit) and `CLOUDFLARE_ACCOUNT_ID`, and
skips with a notice without them. `bunx wrangler@4.169.0 dev` in `packages/rooms` runs the same worker locally, after a
playground build.
