import React, { createContext, useCallback, useContext, useMemo, useState } from "react";

/**
 * The app language. `rtl` is true while Arabic is selected. `tr(en, ar)` returns the text
 * for the current language. The state lives here so every component can read it without
 * the flag being passed down as a prop.
 */
type Locale = {
  rtl: boolean;
  toggleLanguage: () => void;
  tr: (en: string, ar: string) => string;
};

const LocaleContext = createContext<Locale | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const [rtl, setRtl] = useState(false);
  const toggleLanguage = useCallback(() => setRtl((current) => !current), []);
  const tr = useCallback((en: string, ar: string) => (rtl ? ar : en), [rtl]);
  const value = useMemo(() => ({ rtl, toggleLanguage, tr }), [rtl, toggleLanguage, tr]);
  return <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  const value = useContext(LocaleContext);
  if (!value) throw new Error("useLocale must be used inside <LocaleProvider>");
  return value;
}
