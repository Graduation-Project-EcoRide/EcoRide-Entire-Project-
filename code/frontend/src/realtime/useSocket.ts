import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import type { Socket } from "socket.io-client";
import { useSession } from "../state/SessionContext";
import { stopTracking } from "../driver/tracker";
import { dropPendingSos } from "../safety/sos";
import { connectSocket, disconnectSocket, getSocket, onReconnect, subscribeSocket } from "./socket";

/** The live connection, or null while signed out. */
function useSocket(): Socket | null {
  return useSyncExternalStore(subscribeSocket, getSocket);
}

/**
 * Runs `handler` for every `event` the server sends to this user. The handler may change on every render without
 * re-subscribing; the subscription follows the connection (a new sign-in is a new socket).
 */
export function useSocketEvent<Payload>(event: string, handler: (payload: Payload) => void) {
  const socket = useSocket();
  const onEvent = useEffectEvent(handler);
  useEffect(() => {
    if (!socket) return;
    const listener = (payload: Payload) => onEvent(payload);
    socket.on(event, listener);
    return () => {
      socket.off(event, listener);
    };
  }, [socket, event]);
}

/** Keeps the socket connection open exactly while a user is signed in. Renders nothing. */
export function RealtimeConnection() {
  const { token } = useSession();
  useEffect(() => {
    if (!token) return;
    connectSocket(token);
    return () => {
      disconnectSocket();
      // signed out (or another account): the GPS of a trip stops with the session
      void stopTracking();
      dropPendingSos();
    };
  }, [token]);
  return null;
}

/**
 * A value that lives on the server (a wallet, a list of rides), kept true. It loads when the screen opens and loads again
 * when a socket `event` arrives, when a notification whose type matches `notifications` arrives, after the socket was
 * lost and came back, and when the app returns to the foreground (a missed event is never replayed). `reload()` is for
 * pull to refresh and after a change. `error` is the last failure, cleared by the next success; `data` keeps the last
 * good value. `load` may change on every render (it is read when it runs); when what it reads changes, pass it as `key` to load again.
 */
export function useServerData<T>(load: () => Promise<T>, options: { events?: readonly string[]; notifications?: RegExp; key?: string | number | null } = {}) {
  const [state, setState] = useState<{ data: T | null; error: unknown; loading: boolean }>({ data: null, error: null, loading: true });
  const latest = useRef(load);
  const mounted = useRef(true);
  useLayoutEffect(() => {
    latest.current = load;
  });

  const reload = useCallback(async () => {
    try {
      const data = await latest.current();
      if (mounted.current) setState({ data, error: null, loading: false });
    } catch (error) {
      if (mounted.current) setState((current) => ({ ...current, error, loading: false }));
    }
  }, []);

  // the first load, and again whenever `key` changes (what `load` reads changed, for example the ride it is about)
  const key = options.key;
  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
    };
  }, [reload, key]);

  const socket = useSocket();
  const names = (options.events ?? []).join("|");
  useEffect(() => {
    if (!socket || names === "") return;
    const list = names.split("|");
    const handler = () => void reload();
    for (const name of list) socket.on(name, handler);
    return () => {
      for (const name of list) socket.off(name, handler);
    };
  }, [socket, names, reload]);

  const pattern = options.notifications;
  useSocketEvent<{ type: string }>("notification", (event) => {
    if (pattern?.test(event.type)) void reload();
  });

  useEffect(() => {
    const stopReconnect = onReconnect(() => void reload());
    const appState = AppState.addEventListener("change", (next) => {
      if (next === "active") void reload();
    });
    return () => {
      stopReconnect();
      appState.remove();
    };
  }, [reload]);

  const setData = useCallback((data: T) => setState({ data, error: null, loading: false }), []);
  return { ...state, reload, setData };
}
