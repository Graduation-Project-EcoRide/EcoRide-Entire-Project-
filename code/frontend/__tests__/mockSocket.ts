/**
 * A replacement for `socket.io-client` in the smoke tests (installed by __tests__/setup.ts). `io()` returns a fake
 * socket that never touches the network; a test plays the server with `mockSockets.last().serverEmit(...)`.
 */
type Listener = (...args: unknown[]) => void;

export class FakeSocket {
  connected = false;
  closed = false;
  readonly sent: { event: string; args: unknown[] }[] = [];
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(
    readonly url: string,
    readonly options: { auth?: { token?: string } },
  ) {
    this.connected = true;
  }

  on(event: string, listener: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)?.add(listener);
    return this;
  }

  off(event: string, listener: Listener) {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  emit(event: string, ...args: unknown[]) {
    const last = args[args.length - 1];
    const payloadArgs = typeof last === "function" ? args.slice(0, -1) : args;
    this.sent.push({ event, args: payloadArgs });
    // a client event with an acknowledgement: answered by the test's handler, or { ok: true }
    if (typeof last === "function") {
      const answer = acks.get(event)?.(payloadArgs[0]) ?? { ok: true };
      if (answer !== "never") (last as (ack: unknown) => void)(answer);
    }
    return this;
  }

  connect() {
    this.closed = false;
    this.connected = true;
    return this;
  }

  close() {
    this.closed = true;
    this.connected = false;
    return this;
  }

  /** Play the server: deliver `event` to the app's listeners. Wrap in `act` (see `serverEmit` in helpers.tsx). */
  deliver(event: string, ...args: unknown[]) {
    for (const listener of [...(this.listeners.get(event) ?? [])]) listener(...args);
  }
}

const created: FakeSocket[] = [];
const acks = new Map<string, (payload: unknown) => unknown>();

export const mockSockets = {
  /** The newest socket the app opened (null if none). */
  last: (): FakeSocket | null => created[created.length - 1] ?? null,
  /** Sockets the app opened and has not closed. */
  open: (): FakeSocket[] => created.filter((socket) => !socket.closed),
  count: (): number => created.length,
  /** How the server answers a client event with an acknowledgement ("never" for no answer). Default: { ok: true }. */
  ack(event: string, answer: (payload: unknown) => unknown) {
    acks.set(event, answer);
  },
  reset() {
    created.length = 0;
    acks.clear();
  },
};

/** What `jest.mock("socket.io-client")` returns. */
export const socketIoClientMock = {
  io: (url: string, options: { auth?: { token?: string } } = {}) => {
    const socket = new FakeSocket(url, options);
    created.push(socket);
    return socket;
  },
};
