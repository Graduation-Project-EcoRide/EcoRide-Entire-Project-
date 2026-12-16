import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import { useSocketEvent } from "../realtime/useSocket";
import { useSession } from "../state/SessionContext";
import type { AppNotification } from "./describe";

/** At most this many are kept; the oldest drop off (the list is for this session only: INTEGRATION_ROADMAP D7). */
const MAX_NOTIFICATIONS = 100;

/** What the server sends in the `notification` socket event (docs/socket-events.md). */
type NotificationEvent = { type: string; params?: Record<string, unknown>; at: string };

type Notifications = {
  /** Newest first. */
  items: AppNotification[];
  unreadCount: number;
  /** The latest planned-maintenance announcement, until the user closes it. */
  maintenance: AppNotification | null;
  markAllRead: () => void;
  dismissMaintenance: () => void;
};

const NotificationsContext = createContext<Notifications | null>(null);

/**
 * The notifications received in this session, kept in memory (the server stores none). They belong to the signed-in
 * user: after a sign-out or a different user's sign-in the list is empty again.
 */
export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const { me } = useSession();
  const userId = me?.id ?? null;
  const [stored, setStored] = useState<{ ownerId: number | null; items: AppNotification[]; maintenanceId: number | null }>({
    ownerId: null,
    items: [],
    maintenanceId: null,
  });
  const nextId = useRef(1);

  useSocketEvent<NotificationEvent>("notification", (event) => {
    const params = Object.fromEntries(Object.entries(event.params ?? {}).map(([key, value]) => [key, String(value)]));
    const item: AppNotification = { id: nextId.current++, type: event.type, params, at: event.at, read: false };
    setStored((current) => ({
      ownerId: userId,
      items: [item, ...(current.ownerId === userId ? current.items : [])].slice(0, MAX_NOTIFICATIONS),
      maintenanceId: event.type === "MAINTENANCE" ? item.id : current.ownerId === userId ? current.maintenanceId : null,
    }));
  });

  const markAllRead = useCallback(() => {
    setStored((current) => (current.items.some((item) => !item.read) ? { ...current, items: current.items.map((item) => ({ ...item, read: true })) } : current));
  }, []);
  const dismissMaintenance = useCallback(() => {
    setStored((current) => ({ ...current, maintenanceId: null }));
  }, []);

  const value = useMemo<Notifications>(() => {
    const items = stored.ownerId === userId ? stored.items : [];
    return {
      items,
      unreadCount: items.filter((item) => !item.read).length,
      maintenance: stored.ownerId === userId ? (items.find((item) => item.id === stored.maintenanceId) ?? null) : null,
      markAllRead,
      dismissMaintenance,
    };
  }, [stored, userId, markAllRead, dismissMaintenance]);

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): Notifications {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error("useNotifications must be used inside <NotificationsProvider>");
  return value;
}
