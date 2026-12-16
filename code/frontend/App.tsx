import { DriverStatusSync } from "./src/driver/DriverStatusSync";
import { LocaleProvider } from "./src/i18n/LocaleContext";
import { NotificationsProvider } from "./src/notifications/NotificationsContext";
import { SettingsProvider } from "./src/settings/SettingsContext";
import { RealtimeConnection } from "./src/realtime/useSocket";
import { SessionProvider } from "./src/state/SessionContext";
import { AppStateProvider } from "./src/state/AppStateContext";
import { NavigationProvider } from "./src/state/NavigationContext";
import { AppShell } from "./src/shell/AppShell";

export default function App() {
  return (
    <LocaleProvider>
      <SessionProvider>
        <RealtimeConnection />
        <DriverStatusSync />
        <SettingsProvider>
          <NotificationsProvider>
            <AppStateProvider>
              <NavigationProvider>
                <AppShell />
              </NavigationProvider>
            </AppStateProvider>
          </NotificationsProvider>
        </SettingsProvider>
      </SessionProvider>
    </LocaleProvider>
  );
}
