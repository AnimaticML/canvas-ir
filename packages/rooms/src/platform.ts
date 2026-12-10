// The few parts of the Workers runtime the worker uses, typed here rather than through @cloudflare/workers-types,
// whose globals clash with the DOM types the rest of the repo builds against.

/** A server-side WebSocket: it can keep a small value that survives the Durable Object hibernating. */
export interface Socket {
  send(text: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

export interface DurableObjectState {
  /** Takes a socket in a way that lets the object sleep between messages. */
  acceptWebSocket(socket: Socket): void;
  getWebSockets(): Socket[];
  /** The object's own store, kept across restarts and hibernation. */
  readonly storage: {
    get(key: string): Promise<unknown>;
    put(key: string, value: unknown): Promise<void>;
  };
}

interface DurableObjectStub {
  fetch(request: Request): Promise<Response>;
}

export interface DurableObjectNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DurableObjectStub;
}

export interface Fetcher {
  fetch(request: Request): Promise<Response>;
}

/** Both ends of a new WebSocket: one goes back to the browser, the room keeps the other. */
export const socketPair = (): { readonly client: Socket; readonly server: Socket } => {
  const Pair = (globalThis as unknown as { WebSocketPair: new () => Record<0 | 1, Socket> })
    .WebSocketPair;
  const pair = new Pair();
  return { client: pair[0], server: pair[1] };
};

/** The response that hands the browser its end of the socket. */
export const upgraded = (client: Socket): Response => {
  const init: ResponseInit & { webSocket: Socket } = { status: 101, webSocket: client };
  return new Response(null, init);
};
