/**
 * The one Socket.io connection to the backend (docs/socket-events.md in code/backend): live events, notifications,
 * chat and GPS. It is opened with the session's token after sign-in and closed at sign-out. This module is plain
 * TypeScript (no React) so the live tests can use it; screens use the hooks in `useSocket.ts`.
 */
import { io, type Socket } from "socket.io-client";
import { reportUnauthorized, serverOrigin } from "../api/client";

let current: Socket | null = null;
const subscribers = new Set<() => void>();
const changed = () => subscribers.forEach((notify) => notify());
const reconnectHandlers = new Set<() => void>();

/**
 * Runs `handler` each time the connection is back after a loss (not for the first connection). The backend does not
 * replay what was missed and does not restore rooms, so a screen reloads its data over REST here (docs/socket-events.md).
 */
export function onReconnect(handler: () => void): () => void {
  reconnectHandlers.add(handler);
  return () => {
    reconnectHandlers.delete(handler);
  };
}

/** Opens the connection with `token` (closing an earlier one). Socket.io reconnects by itself. */
export function connectSocket(token: string) {
  disconnectSocket();
  const socket = io(serverOrigin(), { auth: { token }, transports: ["websocket"] });
  socket.on("connect_error", (error: Error) => {
    // The token was revoked or expired, or the account was suspended or banned: the same as a 401. During a password
    // or phone change the old token is refused on purpose; reportUnauthorized ignores that (see withTokenRotation).
    if (error.message === "UNAUTHENTICATED" && socket === current) {
      socket.close();
      reportUnauthorized(token);
    }
  });
  let connectedBefore = false;
  socket.on("connect", () => {
    // the server does not restore rooms after a reconnect: join the rides again, then let the screens reload
    if (connectedBefore && socket === current) {
      joinedRides.forEach((rideId) => socket.emit("ride:join", { rideId }, () => undefined));
      reconnectHandlers.forEach((handler) => handler());
    }
    connectedBefore = true;
  });
  socket.on("disconnect", (reason: string) => {
    // The server closes a session's sockets when its token is revoked; Socket.io does not retry that case by
    // itself. Connecting again either succeeds (the account is fine) or fails with UNAUTHENTICATED (above).
    // A socket already replaced (a new token, a sign-out) stays closed.
    if (reason === "io server disconnect" && socket === current) socket.connect();
  });
  current = socket;
  changed();
}

export function disconnectSocket() {
  joinedRides.clear();
  if (!current) return;
  current.close();
  current = null;
  changed();
}

export const getSocket = (): Socket | null => current;

/** The answer of a client event (docs/socket-events.md): `{ ok: true, ... }` or `{ ok: false, error }`; OFFLINE when there is no connection or no answer in time. */
type SocketAck = { ok: boolean; error?: string; km?: number; ignored?: string };

function emitWithAck(event: string, payload: unknown, timeoutMs = 5000): Promise<SocketAck> {
  const socket = current;
  if (!socket || !socket.connected) return Promise.resolve({ ok: false, error: "OFFLINE" });
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve({ ok: false, error: "OFFLINE" }), timeoutMs);
    socket.emit(event, payload, (ack: SocketAck) => {
      clearTimeout(timer);
      resolve(ack ?? { ok: false, error: "OFFLINE" });
    });
  });
}

const joinedRides = new Set<number>();

/** Joins the room of a ride (its live position and updates). Kept, so a reconnect joins it again. */
export function joinRide(rideId: number): Promise<SocketAck> {
  joinedRides.add(rideId);
  return emitWithAck("ride:join", { rideId });
}

export function leaveRide(rideId: number) {
  joinedRides.delete(rideId);
  current?.emit("ride:leave", { rideId }, () => undefined);
}

/** The driver's position during a ride in progress (every 5 seconds). The answer carries the distance driven so far (`km`). */
export function sendLocation(fix: { rideId: number; lng: number; lat: number; accuracy?: number }): Promise<SocketAck> {
  return emitWithAck("location:update", fix);
}

export function subscribeSocket(notify: () => void): () => void {
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
  };
}
