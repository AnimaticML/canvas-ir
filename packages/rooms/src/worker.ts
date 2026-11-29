// The Cloudflare worker: the playground's static files, and /rooms/<name> opened as a WebSocket to that room's
// Durable Object. The room keeps who is in it on the sockets themselves, so it can hibernate between messages, and
// leaves what to say to protocol.ts.
import { arrive, leave, peerOf, respond, ROOM_NAME } from "./protocol";
import type { Outgoing, Peer } from "./protocol";
import { socketPair, upgraded } from "./platform";
import type { DurableObjectNamespace, DurableObjectState, Fetcher, Socket } from "./platform";

interface Env {
  readonly ROOMS: DurableObjectNamespace;
  readonly ASSETS: Fetcher;
}

export default {
  fetch(request: Request, env: Env): Promise<Response> | Response {
    const name = ROOM_NAME.exec(new URL(request.url).pathname)?.[1];
    if (name === undefined) {
      return env.ASSETS.fetch(request);
    }
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
      return new Response("A room is joined over a WebSocket", { status: 426 });
    }
    return env.ROOMS.get(env.ROOMS.idFromName(name)).fetch(request);
  },
};

const isPeer = (value: unknown): value is Peer =>
  typeof value === "object" && value !== null && "id" in value && typeof value.id === "string";

export class Room {
  constructor(private readonly state: DurableObjectState) {}

  /** Everyone in the room, by their socket. */
  private peers(): Map<Socket, Peer> {
    const peers = new Map<Socket, Peer>();
    for (const socket of this.state.getWebSockets()) {
      const peer = socket.deserializeAttachment();
      if (isPeer(peer)) {
        peers.set(socket, peer);
      }
    }
    return peers;
  }

  private deliver(outgoing: readonly Outgoing[]): void {
    const sockets = new Map([...this.peers()].map(([socket, peer]) => [peer.id, socket]));
    for (const { to, message } of outgoing) {
      sockets.get(to)?.send(JSON.stringify(message));
    }
  }

  fetch(request: Request): Response {
    const others = [...this.peers().values()];
    const peer = peerOf(new URL(request.url).searchParams, crypto.randomUUID().slice(0, 8));
    const { client, server } = socketPair();
    this.state.acceptWebSocket(server);
    server.serializeAttachment(peer);
    this.deliver(arrive(others, peer, Date.now()));
    return upgraded(client);
  }

  webSocketMessage(socket: Socket, data: string | ArrayBuffer): void {
    const peers = this.peers();
    const from = peers.get(socket);
    if (!from || typeof data !== "string") {
      return;
    }
    const others = [...peers.values()].filter((peer) => peer.id !== from.id);
    this.deliver(respond({ others, now: Date.now() }, from, data));
  }

  webSocketClose(socket: Socket): void {
    const peers = this.peers();
    const gone = peers.get(socket);
    peers.delete(socket);
    if (gone) {
      this.deliver(leave([...peers.values()], gone.id));
    }
    socket.close(1000, "Left the room");
  }

  webSocketError(socket: Socket): void {
    this.webSocketClose(socket);
  }
}
