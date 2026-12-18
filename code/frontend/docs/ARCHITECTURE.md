# Architecture

EcoRide is an Expo / React Native app (TypeScript, strict) that talks to the backend in `code/backend` (REST under `/api/v1` and Socket.io; see [INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md)). It has no navigation library. This page explains how it is put together. The commands to run it are in the [README](../README.md).

## The shape of the app

```
App.tsx                      19 lines: only composes the providers
  LocaleProvider             language, right-to-left, tr(en, ar)
    SessionProvider          who is signed in: role, name, phone
      AppStateProvider       typed drafts and flags that must survive leaving a screen
        NavigationProvider   current screen, history, notice, navigation actions
          AppShell           header, tab bar, logout dialog, Android Back, logout
            ScreenRouter     picks the screen for the current ScreenId
              <one screen>
```

## State

Four contexts hold everything, each with one job. A screen reads only what it needs through a hook.

| Context | Hook | Holds |
|---|---|---|
| `LocaleContext` (`src/i18n/`) | `useLocale()` | `rtl`, `toggleLanguage`, `tr(en, ar)` |
| `SessionContext` (`src/state/`) | `useSession()`, `useSessionRole()` | `me` (the backend user), the token, `isDriver`, `userName`, `phone`, and `signIn`, `signOut`, `setUser`, `replaceToken`. Only the Settings role switch changes the role: navigating never does |
| `AppStateContext` (`src/state/`) | `useAppState()`, `useAppControl()` | typed values (the name being edited, the ride form, the chat draft, ...) and their setters |
| `NavigationContext` (`src/state/`) | `useNavigation()` | `screen`, `history`, `notice`, and the actions `go`, `replaceWith`, `tabTo`, `back`, `showNotice`, `clearNotice` |

- **Drafts live above the screens**, so a typed value survives leaving a screen and coming back. Only logout clears them. `resetAppState()` is typed against `src/state/initialState.ts`, so TypeScript fails if a value has no setter.
- **Typing must not re-render the shell.** `useAppState()` changes on every keystroke. The shell and the navigation provider therefore read only the small contexts `useAppControl()` and `useSessionRole()`, which change rarely. The budget tests in `perf/budget.perf.tsx` fail if that is broken.

## Navigation

- `src/navigation/routes.ts` is the route table: one entry per screen (kind `auth`, `tab` or `stack`, header title, tab-bar rule). The shell and the navigation provider use its helpers (`isAuthScreen`, `showsBackArrow`, `showsTabBar`, `routeTitle`).
- [ARCHITECTURE.md](ARCHITECTURE.md) is the full transition table: every screen, how it is opened, what Back does on iOS and on the Android hardware key.
- **Adding a screen:** extend the `ScreenId` union in `src/types.ts` (TypeScript then fails until the route table has an entry), add the route entry, create the component in `src/screens/<group>/`, add a case in `ScreenRouter.tsx`, and update `ARCHITECTURE.md`.
- Change password and Change phone stay signed in with the new token the server gives, and return with `back()`. Login opens the home screen of the last-used mode (UC-ER-02).

## Screens and shared code

- `src/screens/auth/`: `AuthScreen` draws the header, notice and language button and owns the OTP timers; `LoginView`, `SignupView`, `OtpView` and `ForgotView` own their fields.
- `src/screens/passenger/`, `driver/`, `shared/` (used by both roles: Settings, Wallet, Map, Chat, ...).
- `src/components/`: `primitives.tsx` (`Txt`, `Button`, `Field`, `Card`, `Notice`, `PageScroll`, ...), `shared.tsx`, `RideCard`, `BottomTabs`, `MapPreview`, `sharedStyles.ts` (layout styles used by more than one screen).
- `src/hooks.ts`: `useAndroidBack` (one hardware-Back subscription that always calls the latest handler), `useOtpTimer`, `useToggleLanguage`.
- `src/validation.ts`: pure validators that return reason codes; the messages stay in the screens. `src/constants.ts`: limits and timers.

## Bilingual with right-to-left

English and Arabic are both supported. Text goes through `tr(en, ar)`; layout reads `rtl` and flips with a single manual `flexDirection: "row-reverse"`. `Txt` and the text inputs set `textAlign` and `writingDirection: "auto"` in Arabic so data such as phone numbers and amounts keeps its order. Any new UI text needs both languages and an RTL-aware layout.

## Theme

`src/theme.ts` holds `palette` and `radius`. **No color is written inside a screen or component** (test S6 fails on any hex or `rgba` literal outside this file). The one-off shades are named tokens with their original values.

**Role colours.** The passenger's UI is light green (green actions, mint highlights such as the selected tab) and the driver's is dark green (teal), as in `design/stitch-mockups`. `ACCENTS` in `theme.ts` holds both families and `useAccent()` (`state/SessionContext.tsx`) returns the current role's. The base components take it by default: `Button`, `Chip`, `Avatar`, `WalletCard`, `SettingRow`, `ChoiceChips`, `Notice`, the section links and the tab bar; `Txt` and `AppIcon` accept `color="accent"`. So a shared screen (Wallet, Settings, Profile, Become a driver, Notifications) follows the role, and a passenger never sees driver teal. Pass `tone` or a colour only when the meaning is fixed (a driver-only screen, a warning, money received).

## The backend (API layer)

The app is being connected to the backend in `code/backend` phase by phase ([INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md)). Sign-in (Phase 1) and the live connection with notifications (Phase 2) are real; the other screens still show sample data until their phase.

- **`src/api/`** is the only place that talks to the server.
  - `client.ts` (`apiRequest`): the base URL is the server's origin from `EXPO_PUBLIC_API_BASE_URL` (the client adds `/api/v1`); it sends the token as `Authorization: Bearer`, has a 15-second timeout, and throws `ApiError { status, code, details }`, with `NETWORK_ERROR` when there was no answer. A 401 on a request that carried the token calls the shell's "session ended" handler.
  - `generated/schema.d.ts` is generated from the backend's OpenAPI file by `npm run api:sync`, so every path, body and answer is typed: a request of the wrong shape fails `npm run typecheck`.
  - `errors.ts` turns an error code into English and Arabic (a raw server message is never shown).
  - One file per domain (`auth.ts` today), and `tokenStore.ts` (the token in `expo-secure-store`).
- **`src/realtime/`** is the live connection. `socket.ts` (plain TypeScript) opens one Socket.io connection with the session's token and closes it at sign-out; a `connect_error` of `UNAUTHENTICATED` ends the session like a 401, and a socket the server closed (revoked token) is opened again, which then fails the same way. **Token rotation:** a password or phone change runs inside `withTokenRotation` (`src/api/client.ts`), because the server revokes the old token and closes this device's socket just before it answers with the new token; a refusal of the old token (socket or 401) is ignored during the change, and a socket already replaced never reconnects. `RealtimeConnection` (rendered once in `App.tsx`) keeps it open exactly while signed in; `useSocketEvent(event, handler)` lets a screen or provider listen.
- **`src/notifications/`** turns the server's `notification` events into the Notifications screen. `generated/catalog.ts` is the backend's English and Arabic text for every type (generated by `npm run api:sync`; the one non-bilingual type, `CHAT_MESSAGE`, is shown as sent); `describe.ts` renders a text (rejection reason codes become text in the language in use), picks the icon and the screen a card opens (a screen built in a later phase opens Home for now); `NotificationsContext` keeps this session's notifications in memory (newest first, at most 100, per user); `UnreadDot` is the bell dot; `MaintenanceBanner` shows a maintenance announcement on the home screens until it is dismissed. The server stores no notifications, so the list is empty after a restart.
- **Driver.** `src/api/driver.ts` has the profile, application, renewal and vehicle-change calls; `src/driver/` has `useDriverProfile` (reloads on `DRIVER_*`, `RENEWAL_*` and `VEHICLE_CHANGE_*` notifications), `DriverStatusSync` (refreshes `me` on the same events, so the role and the Settings row follow the server) and `DriverStatusBanner` (Driver home). The public settings (`GET /settings/public`, signed-in only) load into `SettingsProvider` after sign-in. `DriverApplyScreen` shows what the server says (form, pending, rejected, approved, suspended); the form drafts live in the app state, renewal and vehicle change keep their own state. Documents are picked with `pickDocument` (photo or PDF, 5 MB) and kept as `content://` addresses.
- **Places, the map and rides.** `src/api/geo.ts` (search, reverse, route) and `src/api/rides.ts` (offer, list, read, edit, cancel). `src/places/` has `PlaceField` (3 characters, a 400 ms pause, choosing stores `{ address, lng, lat }`, "use my location" through `expo-location`), `usePlannedRoute` and the permission hook. `RideMap` draws the route and pins with `react-native-maps` over OpenStreetMap tiles (`EXPO_PUBLIC_MAP_TILES_URL`, DI-37); it is not pannable unless `interactive`. The line is always the backend's full road geometry (`route` from the ride, or `POST /geo/route` for a preview), every `[lng, lat]` point converted once (`useMemo`); it is never built from the pins, so a ride without a route shows only its pins. While the preview loads, or when routing fails, `RideForm` shows the pins with a spinner or the error text, never a straight line. Offering or editing a ride is four steps, each a screen in the route table: the start and the destination on the full-screen map picker (`src/places/LocationPicker.tsx`: a fixed center pin, the address of the center from `GET /geo/reverse` 400 ms after the map stops, only the latest answer counted; tap, search and "My location" move the camera; Confirm only with an address), the route review (`RideRouteScreen`: the road route full screen, stops picked on the same picker, distance, time, estimated fare), then the details (`RideForm`: departure and seats; `OfferRideScreen` publishes, `EditRideScreen` saves). `useRidePlan` (`src/driver/`) hands the steps the draft they change: `rideDraft` for a new ride, `rideEdit.draft` for an edit (`ridePlanFor` says which; `rideStopAt` is the stop being picked). An edit after an acceptance skips the map steps. `useUpcomingRides` (`src/driver/rides.ts`) feeds Driver home (My rides, including the ride in progress) and reloads on `ride:updated` and `booking:updated`; `DriverRideScreen` ("My ride") edits and cancels.
- **Keeping server data true (`useServerData`).** `src/realtime/useSocket.ts` has `useServerData(load, { events, notifications })`: a screen's server value loads when it opens, again when one of its socket `events` arrives, when a notification of a matching type arrives, after the socket was lost and came back (`onReconnect`, the second `connect` of a socket) and when the app returns to the foreground. The backend replays nothing, so this is what keeps a balance, a booking or a chat from going stale. The wallet, the ledger, the driver profile, the upcoming rides, the bookings, the requests, a ride's passengers and the chat use it.
- **Bookings and chat (Phases 7-8).** `src/api/bookings.ts` (passenger) and `src/api/requests.ts` (driver) hold the calls; `src/bookings.tsx` the shared pieces (status chip, fare range, person row, time left). Search results live in the app state (`searchResult`) so Ride details and Back keep them. `src/api/chat.ts` reads a chat page by page and sends; `ConversationScreen` is the `conversation` stack screen and `ChatScreen` the Messages list. `notificationTarget(type, params)` (`notifications/describe.ts`) says which screen and which booking or ride a notification opens; the backend sends ids as numbers.
- **The trip (Phase 9).** `src/driver/tracker.ts` sends the driver's GPS (`location:update` every 5 s) through a background location task when the build can run it, else a foreground watch (Expo Go); `useTracker()` reads its state (ride, distance, last fix). `socket.ts` joins ride rooms again after a reconnect. `ActiveRide` is the driver's `activeRide` screen during a ride (it offers the ratings of the paid passengers once the ride has ended), `TripMap` the passenger's trip map (the stack screen `map`, "Your trip"). Both roles have the same four tabs: Home, Messages, Activity (ratings to give, then the rides driven or the trips taken) and Settings ([DRIVER_UI_PLAN.md](Archive/DRIVER_UI_PLAN.md), [PASSENGER_UI_PLAN.md](Archive/PASSENGER_UI_PLAN.md)). Map tiles come from the backend's tile proxy.
- **After the trip (Phase 10).** `src/payments.tsx` holds the payment actions of both roles and the rating form; `PendingRatings` sits on the Activity tab of both roles; Activity pages `bookings/mine?status=past` (`PassengerHistory`) or `rides/mine?status=past` (`DriverHistory`), both in `screens/shared/HistoryScreen.tsx`.
- **Safety and support (Phase 11).** `src/safety/` holds the `ShareTrip` button (there is no SOS and no call-the-police shortcut: removed on 2026-12-17); `src/api/support.ts` the tickets; the `ticket` screen shows one request.
- **Session.** `SessionContext` keeps `me` (the backend's user) and the token, and signs in and out. `userName`, `phone` and `isDriver` come from `me`. At startup the shell shows a loading view, checks the stored token with `GET /me` and opens the home of `lastMode`.
- **Account** (Phase 3): `src/api/me.ts` (name, photo, mode, password, phone, deletion, log out everywhere). A person's photo is private, so `UserPhoto` loads it with `expo-image` and the `Authorization` header (React Native's own `Image` does not send it in Expo Go); an upload sends a `File` from `expo-file-system`, because Expo's fetch cannot send the old `{ uri, name, type }` object. Passwords and codes typed for Change password, Change phone and Delete account stay in those screens (local state), never in the app state.
- **Wallet** (Phase 4): `src/api/wallet.ts` (balances, ledger pages, top-up as a multipart form with a `File`, withdrawal), `src/wallet/` (`useWallet` and `useLedger` load when the screen opens and again when a money notification arrives, the list in `moneyEvents.ts`; `transactionText.ts` titles and icons), `src/api/format.ts` (money as `12.50 JOD` / `12.50 دينار`, Jordan date and time; no float arithmetic: `amountToCents` reads the digits as text), `src/api/reasons.ts` (rejection reason codes as text, shared with the notifications), `DateTimeField` (the system date, then time dialog) and `pickImage` (the system photo picker, JPEG or PNG up to 5 MB, shared with the profile photo). The top-up and withdrawal forms are drafts in the app state, so they survive leaving the screen and are cleared at logout.
- Nothing is logged. Security details: [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md).

## Quality gates

| Gate | What it protects |
|---|---|
| `npm run typecheck` | strict TypeScript with `noUncheckedIndexedAccess`, `noUnusedLocals`, `exactOptionalPropertyTypes` and more (test S5 pins the flags) |
| `npm run lint` | ESLint with the Expo config, plus no `console` |
| `npm run test:smoke` | the real app, driven through its UI only (visible text, labels, roles), in English and Arabic; sections A to U. Tests never import app internals, so files can move without breaking them. The backend is `__tests__/mockApi.ts`, a table of canned answers typed from the OpenAPI file (`__tests__/apiFixtures.ts` is part of the typecheck); the live connection is the fake `socket.io-client` of `__tests__/mockSocket.ts`; the date dialogs are `__tests__/mockDatePicker.ts`; the clock is fixed at 10:00 in Jordan (`__tests__/setup.ts`) |
| `npm run test:live` | the app's API layer and socket connection against the real backend (the backend's end-to-end stack on `ecoride_test`, with a fake clock and captured codes; `live/`). Needs MySQL and `code/backend` |
| UI parity golden | a hash of the rendered tree of 42 screens in two languages; it never changes silently |
| `npm run perf` | render counts per keystroke and per screen, and the export size; budgets that fail if a regression returns |
| Repository hygiene (test S) | LF line endings, no BOM, no unused exports, no color literals, lint and strict flags in place, no web script |

## What is deliberately not here

- No analytics and no web target. Push notifications and the rest of the backend come in the later integration phases.
- No navigation library: the route table and one provider cover every transition (see [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md)).
- No Prettier: it would rewrite every file for no behavioral gain.

## Navigation

How screens are opened and left in the app. There is no navigation library: `NavigationProvider` ([src/state/NavigationContext.tsx](../src/state/NavigationContext.tsx)) holds `screen`, `history` and `notice`, and [src/navigation/routes.ts](../src/navigation/routes.ts) describes every screen. This table was generated from those two files and from the navigation calls in `src/`; update it when a screen or a transition changes.

### Screens

| Screen | Kind | Header title (EN / AR) | Back arrow | Tab bar | Hardware Back (Android) | Opened from (code that navigates here) |
|---|---|---|---|---|---|---|
| login | auth | EcoRide (default) | no | no | not handled: the OS leaves the app | app start, logout, back() from sign up or forgot, ForgotView (replaceWith) |
| signup | auth | EcoRide (default) | no | no | back() | LoginView (go) |
| otp | auth | EcoRide (default) | no | no | back() | ForgotView (go), SignupView (go) |
| forgot | auth | EcoRide (default) | no | no | back() | LoginView (go), OtpView (replaceWith), SecurityScreen (go) |
| home | tab (root) | EcoRide (default) | no | yes | not handled: the OS leaves the app | LoginView (replaceWith), OtpView (replaceWith), SettingsScreen (replaceWith), BookingScreen "Back to Home" (tabTo), bottom tab bar (passenger tabs) |
| chat | tab (root) | Messages / الرسائل | no | yes | not handled: the OS leaves the app | bottom tab bar (both roles), AlertsScreen cards (go(target)) |
| activity | tab (root) | EcoRide (default) | no | yes | not handled: the OS leaves the app | bottom tab bar (both roles) |
| settings | tab (root) | EcoRide (default) | no | yes | not handled: the OS leaves the app | bottom tab bar (both roles) |
| driverHome | tab (root) | EcoRide (default) | no | yes | not handled: the OS leaves the app | LoginView (replaceWith), SettingsScreen (replaceWith), bottom tab bar (driver tabs) |
| requests | tab (root) | Passenger requests / طلبات الركاب | no | yes (highlights driverHome) | not handled: the OS leaves the app | DriverHomeScreen (tabTo) |
| searchPickUp | stack | Choose the pick-up / اختر نقطة الانطلاق | yes | no | back() | HomeScreen "Find a ride" (go); RidesScreen, the pick-up row (go; Confirm returns with back()) |
| searchDropOff | stack | Choose the drop-off / اختر الوجهة | yes | no | back() | SearchPickScreen pick-up, Confirm pick-up (go); RidesScreen, the drop-off row (go; Confirm returns with back()) |
| rides | stack | Find a ride / ابحث عن رحلة | yes | no | back() | SearchPickScreen drop-off, Confirm drop-off (go) |
| rideDetail | stack | Ride details / تفاصيل الرحلة | yes | no | back() | RidesScreen (go) |
| booking | stack | Booking / الحجز | yes | no | back() | RideDetailScreen (go), HomeScreen booking cards (go), passenger booking notifications (go) |
| map | stack | Your trip / رحلتك | yes | no | back() | HomeScreen "Open the trip" on the trip under way (go), BookingScreen "Open the trip map" (go), passenger trip notifications (go) |
| wallet | stack | Wallet / المحفظة | yes | no | back() | AlertsScreen cards (go(target)), BookingScreen (go), DriverHomeScreen (go), HomeScreen (go), SettingsScreen (go) |
| alerts | stack | Notifications / الإشعارات | yes | no | back() | AppShell (go), DriverHomeScreen (go), HomeScreen (go), SettingsScreen (go) |
| profile | stack | Personal information / المعلومات الشخصية | yes | no | back() | SettingsScreen (go), ChangePhoneScreen (back after success) |
| security | stack | Password & security / كلمة المرور والأمان | yes | no | back() | SettingsScreen (go) |
| changePassword | stack | Change password / تغيير كلمة المرور | yes | no | back() | SecurityScreen (go) |
| changePhone | stack | Change phone number / تغيير رقم الهاتف | yes | no | back() | ProfileScreen (go) |
| deleteAccount | stack | Delete account / حذف الحساب | yes | no | back() | SecurityScreen (go) |
| support | stack | Help & support / المساعدة والدعم | yes | no | back() | AlertsScreen cards (go(target)), SettingsScreen (go) |
| ticket | stack | Support request / طلب الدعم | yes | no | back() | SupportScreen "My requests" (go) |
| driverApply | stack | Become a driver / انضم كسائق | yes | no | back() | AlertsScreen cards (go(target)), SettingsScreen (go) |
| ridePickStart | stack | Choose the start / اختر نقطة الانطلاق | yes | no | back() | DriverHomeScreen "Create new ride" (go, `ridePlanFor` "offer"); DriverRideScreen Edit before any acceptance (go, "edit") |
| ridePickEnd | stack | Choose the destination / اختر الوجهة | yes | no | back() | RidePickScreen start, Confirm start (go) |
| rideRoute | stack | Your route / مسارك | yes | no | back() | RidePickScreen end, Confirm destination (go) |
| ridePickStop | stack | Choose a stop / اختر محطة | yes | no | back() | RideRouteScreen "Add a stop" or Change (go, `rideStopAt`); Confirm stop returns with back() |
| offerRide | stack | Create a ride / إنشاء رحلة | yes | no | back() | RideRouteScreen Continue (go), when `ridePlanFor` is "offer" |
| editRide | stack | Edit ride / تعديل الرحلة | yes | no | back() | RideRouteScreen Continue (go) when `ridePlanFor` is "edit"; DriverRideScreen Edit after an acceptance (go, the map steps skipped). Save: replaceWith("driverRide", notice) |
| driverRide | stack | My ride / رحلتي | yes | no | back() | DriverHomeScreen ride cards (go), Activity ride cards (go), driver notifications (go) |
| activeRide | stack | Active ride / الرحلة الجارية | yes | no | back() | StartRide Start ride and "Open the active ride" (go), DriverHomeScreen My rides: Open on the ride in progress (go) |

- **auth**: shown before sign-in, with no app header and no tab bar. One `AuthScreen` component draws login, sign up, OTP and forgot password.
- **tab (root)**: a root screen with no back arrow. `requests` is a root screen with no tab of its own, so the driver's Home tab is shown as selected (`highlightTab`, DI-09).
- **stack**: opened from another screen; the header has a back arrow and no tab bar.

### Actions

| Action | What it does |
|---|---|
| `go(next, notice?)` | Pushes the current screen onto `history` and opens `next`. The notice is cleared, or set to `notice`. |
| `replaceWith(next, notice?)` | Opens `next` as the new root: `history` is cleared. Used for sign-in, OTP success, the end of the reset flow and the role switch. |
| `tabTo(tab)` | Opens a tab screen as a root: `history` is cleared. |
| `back()` | Goes to the last screen in `history`. With an empty `history`: an auth screen goes to Login and resets the password-reset fields; any other screen goes to the role's home (Driver home or Home). Leaving `forgot` also resets those fields. |
| `showNotice(message)`, `clearNotice()` | Set or clear the message under the header. Every navigation action clears it unless it is given a notice. |

### Android hardware Back

One subscription for the whole app (`useAndroidBack`, see [src/shell/AppShell.tsx](../src/shell/AppShell.tsx)). In this order:

1. The logout dialog is open: close it. Stay on the screen.
2. The screen is Login: not handled, so the OS leaves the app.
3. An auth screen or a stack screen: `back()`. The ride steps are stack screens, so Back returns to the step before, which still shows what was chosen there (the drafts are in the app state).
4. Otherwise (a root screen): not handled, so the OS leaves the app.

Tests: sections B, G, H and N of the smoke suite.

### Change password, change phone, delete account (integration Phase 3)

These are ordinary stack screens opened from Security (`changePassword`, `deleteAccount`) and Personal information (`changePhone`). Each does its server calls itself and returns with `back()` plus a notice. Change password and Change phone keep the user signed in with the new token the server gives; Delete account ends the session. The earlier reset-flow detour (`resetReturn`, `restoreStack`) no longer exists: the logged-out Forgot-password flow always ends on Login.
