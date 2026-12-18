import { io } from 'socket.io-client';
import { API_BASE_URL } from '../api/client';

/** The part of a Socket.io client socket that the dashboard uses; the tests replace the real one with a fake that has the same shape. */
export interface SocketLike {
  on: (event: string, listener: (...args: unknown[]) => void) => unknown;
  connect: () => unknown;
  disconnect: () => unknown;
  removeAllListeners: () => unknown;
}

export type SocketFactory = (getToken: () => string | null) => SocketLike;

/**
 * The real connection: the backend's own address and `/socket.io` path (`docs/socket-events.md`), authenticated with the admin token in the
 * handshake. `auth` is a function, so every (re)connection sends the token of that moment: after "change my password" the old token is
 * dead and the connection that follows must carry the new one.
 */
const realFactory: SocketFactory = (getToken) =>
  io(API_BASE_URL, {
    auth: (callback) => {
      callback({ token: getToken() ?? '' });
    },
    reconnectionDelayMax: 10_000,
  });

let factory: SocketFactory = realFactory;
export const createSocket: SocketFactory = (getToken) => factory(getToken);

/** For tests only: put a fake in place of the real socket (and `null` to put the real one back). */
export function setSocketFactory(next: SocketFactory | null): void {
  factory = next ?? realFactory;
}
