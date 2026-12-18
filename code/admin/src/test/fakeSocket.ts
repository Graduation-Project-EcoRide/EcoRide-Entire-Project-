import { setSocketFactory, type SocketLike } from '../realtime/socketFactory';

/**
 * A stand-in for the Socket.io connection with the same shape as `SocketLike`. A test plays the server with `serverEmit`, and the
 * network with `open`, `drop` and `refuse`.
 */
export class FakeSocket implements SocketLike {
  connected = false;
  closed = false;
  connectCalls = 0;
  readonly tokens: (string | null)[] = [];
  private readonly handlers = new Map<string, ((...args: unknown[]) => void)[]>();

  constructor(getToken: () => string | null) {
    this.tokens.push(getToken()); // the token the connection would send in its handshake
  }

  on(event: string, listener: (...args: unknown[]) => void): this {
    this.handlers.set(event, [...(this.handlers.get(event) ?? []), listener]);
    return this;
  }
  connect(): this {
    this.connectCalls += 1;
    return this;
  }
  disconnect(): this {
    this.closed = true;
    this.connected = false;
    return this;
  }
  removeAllListeners(): this {
    this.handlers.clear();
    return this;
  }

  /** The server sends an event. */
  serverEmit(event: string, ...args: unknown[]): void {
    for (const handler of this.handlers.get(event) ?? []) handler(...args);
  }
  /** The connection is made (also each time it is made again). */
  open(): void {
    this.connected = true;
    this.serverEmit('connect');
  }
  /** The connection is lost. */
  drop(reason = 'transport close'): void {
    this.connected = false;
    this.serverEmit('disconnect', reason);
  }
  /** The server refuses the connection, as Socket.io reports it: an Error whose message is the reason. */
  refuse(message: string): void {
    this.serverEmit('connect_error', new Error(message));
  }
}

export const sockets: FakeSocket[] = [];

/** Every socket the app creates from now on is a FakeSocket, kept in `sockets` (the last one is the live one). */
export function installFakeSockets(): void {
  sockets.length = 0;
  setSocketFactory((getToken) => {
    const socket = new FakeSocket(getToken);
    sockets.push(socket);
    return socket;
  });
}

export const lastSocket = (): FakeSocket => {
  const socket = sockets.at(-1);
  if (!socket) throw new Error('The app has not opened a socket.');
  return socket;
};
