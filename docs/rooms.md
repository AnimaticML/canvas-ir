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

## Recording with two cameras

The motion lab has a Room field. Each device opens the lab, starts its camera and joins the same room name; the status
shows how many other cameras are there and how well the clock is known. Record on any device then starts every camera
in the room at one moment on the server's clock, a little ahead so the order reaches all of them, and Stop stops them
all likewise. Each take keeps `sync`: the room, the camera's name, where its t = 0 fell on the server's clock, and how
far that may be off. `offsetBetween(take, other)` in `@canvas-ir/motion` is what to add to a time in `other` for the
same moment in `take`. A busy device may start a frame or more late; the take records when it really started, so the
takes still line up. On GitHub Pages, which has no rooms, `?rooms=<origin of the worker>` names where they are.
