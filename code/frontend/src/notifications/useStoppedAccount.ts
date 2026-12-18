import { useRef } from "react";
import { useSocketEvent } from "../realtime/useSocket";
import type { AppNotification } from "./describe";

/** The notifications that say why the server is about to end this user's session (a suspension or a ban). */
const STOPPED_TYPES = new Set(["ACCOUNT_SUSPENDED", "ACCOUNT_BANNED"]);
/** The reason is only used for the session refusal that follows it; an old one is forgotten. */
const FRESH_MS = 2 * 60_000;

type Stopped = Pick<AppNotification, "type" | "params">;

/**
 * Remembers the latest "your account was suspended / banned" notification. The server sends it first and then revokes the
 * session, so the refusal that follows (`UNAUTHENTICATED`) carries no reason: the app takes the reason from this
 * notification instead of saying only "Your session ended" (admin roadmap A9, "Gaps found" 1).
 *
 * Returns `take()`: the fresh notification, once (it is forgotten afterwards), or null when there is none.
 */
export function useStoppedAccount(): () => Stopped | null {
  const last = useRef<{ item: Stopped; at: number } | null>(null);
  useSocketEvent<{ type: string; params?: Record<string, unknown> }>("notification", (event) => {
    if (!STOPPED_TYPES.has(event.type)) return;
    const params = Object.fromEntries(Object.entries(event.params ?? {}).map(([key, value]) => [key, String(value)]));
    last.current = { item: { type: event.type, params }, at: Date.now() };
  });
  return () => {
    const found = last.current;
    last.current = null;
    return found && Date.now() - found.at < FRESH_MS ? found.item : null;
  };
}
