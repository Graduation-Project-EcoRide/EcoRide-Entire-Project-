import React, { createContext, useContext } from "react";
import { getPublicSettings, type PublicSettings } from "../api/settings";
import { useServerData } from "../realtime/useSocket";
import { useSession } from "../state/SessionContext";

const SettingsContext = createContext<PublicSettings | null>(null);

/**
 * The public settings (the deposit, the driver minimum, the rates, the commission, the match radius): the server needs a
 * signed-in user for them. Null until they arrive, and while signed out. They load after sign-in and again when the Super
 * Admin changes a setting (the socket event `settings:updated`, F58), after the socket was lost and came back, and when
 * the app returns to the foreground, so a change shows without signing in again.
 */
export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { token } = useSession();
  const { data } = useServerData<{ token: string; settings: PublicSettings } | null>(
    async () => (token ? { token, settings: await getPublicSettings() } : null),
    { events: ["settings:updated"], key: token },
  );
  return <SettingsContext.Provider value={data && data.token === token ? data.settings : null}>{children}</SettingsContext.Provider>;
}

export function usePublicSettings(): PublicSettings | null {
  return useContext(SettingsContext);
}
