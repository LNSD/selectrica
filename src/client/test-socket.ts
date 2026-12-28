import { Layer } from 'effect';
import * as Socket from 'effect/socket/Socket';

type Listener = (event: Socket.WebSocketEvent) => void;
type EventType = 'open' | 'message' | 'error' | 'close';

/**
 * One socket the client dialled, driven by the test (adr-004 decision 27): the test opens it, writes server frames
 * into it and drops it, and reads what the client sent.
 */
export class FakeSocket implements Socket.WebSocketLike {
  readyState = 0;
  readonly sent: Array<string> = [];
  /** Set by a test: every later send throws, as a socket does when it cannot take the text. */
  sendFails = false;
  private readonly listeners = new Map<EventType, Set<Listener>>();

  constructor(readonly url: string) {}

  addEventListener(type: EventType, listener: Listener, options?: { readonly once?: boolean }) {
    const wrapped: Listener = options?.once
      ? (event) => {
          this.removeEventListener(type, wrapped);
          listener(event);
        }
      : listener;
    const set = this.listeners.get(type) ?? new Set();
    set.add(wrapped);
    this.listeners.set(type, set);
  }

  removeEventListener(type: EventType, listener: Listener) {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string | Uint8Array<ArrayBuffer>) {
    if (this.sendFails) throw new Error('the socket cannot send');
    this.sent.push(typeof data === 'string' ? data : new TextDecoder().decode(data));
  }

  close(code = 1000) {
    if (this.readyState >= 2) return;
    this.readyState = 3;
    this.emit('close', { code });
  }

  /** The server accepts the WebSocket upgrade. */
  open() {
    this.readyState = 1;
    this.emit('open', {});
  }

  /** The server sends a text frame. */
  receive(frame: unknown) {
    this.emit('message', { data: JSON.stringify(frame) });
  }

  /** The connection ends, abruptly by default. */
  drop(code = 1006) {
    this.close(code);
  }

  get isOpen() {
    return this.readyState === 1;
  }

  private emit(type: EventType, event: Socket.WebSocketEvent) {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }
}

/** A socket that answers the app's pings, as the server does, so the connection outlives the first one. */
export class AnsweringSocket extends FakeSocket {
  override send(data: string | Uint8Array<ArrayBuffer>) {
    super.send(data);
    if (this.sent.at(-1) === JSON.stringify({ type: 'ping' })) this.receive({ type: 'pong' });
  }
}

/** A `WebSocketConstructor` that records every socket the client dials, each a `Dialled`, in order. */
export const fakeSockets = (Dialled: typeof FakeSocket = FakeSocket) => {
  const all: Array<FakeSocket> = [];
  // For each dial, how many earlier sockets were still open or opening when it started.
  const openAtDial: Array<number> = [];
  const layer = Layer.succeed(Socket.WebSocketConstructor, (url: string) => {
    const socket = new Dialled(url);
    openAtDial.push(all.filter((earlier) => earlier.readyState < 2).length);
    all.push(socket);
    return socket;
  });
  return {
    layer,
    all,
    openAtDial,
    /** The socket dialled last; throws when none was dialled. */
    last: () => {
      const socket = all.at(-1);
      if (socket === undefined) throw new Error('no socket was dialled');
      return socket;
    },
  };
};
