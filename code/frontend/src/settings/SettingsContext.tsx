import React, { createContext, useContext, useEffect, useState } from "react";
import { getPublicSettings, type PublicSettings } from "../api/settings";
import { useSession } from "../state/SessionContext";

const SettingsContext = createContext<PublicSettings | null>(null);

/**
 * The public settings (the deposit, the driver minimum, the rates, the commission), read once after sign-in: the
 * server needs a signed-in user for them. Null until they arrive, and while signed out.
 */
export function SettingsProvider({ children }: { children: React.ReactNode }) {
  const { token } = useSession();
  const [loaded, setLoaded] = useState<{ token: string; settings: PublicSettings } | null>(null);

  useEffect(() => {
    if (!token) return;
    let active = true;
    getPublicSettings().then(
      (settings) => {
        if (active) setLoaded({ token, settings });
      },
      () => undefined, // the screens that need a value show a dash until the next sign-in
    );
    return () => {
      active = false;
    };
  }, [token]);

  return <SettingsContext.Provider value={loaded && loaded.token === token ? loaded.settings : null}>{children}</SettingsContext.Provider>;
}

export function usePublicSettings(): PublicSettings | null {
  return useContext(SettingsContext);
}
