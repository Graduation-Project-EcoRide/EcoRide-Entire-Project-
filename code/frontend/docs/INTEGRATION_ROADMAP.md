| 3     | Profile and account                | approved    | 2026-12-12    | smoke 554/554 (13 todo), perf 16/16, live 22/22, typecheck, lint, export | Approved with the review fixes; packages `expo-file-system` and `expo-image` approved; golden changes approved |
| 2     | Live connection and notifications  | approved    | 2026-12-12    | smoke 503/503 (13 todo), perf 17/17, live 10/10 (both live files, cleanup included), typecheck, lint, export | Golden changes approved: alerts, home, settings, logout-dialog |
| 1     | Foundation and sign-in             | approved    | 2026-12-12    | smoke 471/471, perf 17/17, live 6/6, typecheck, lint, export | Live cleanup works since the MySQL root password in `.env` was fixed (2026-12-12) |
# EcoRide: frontend-to-backend integration roadmap

**Status (2026-12-13): Phases 1-8 approved and committed. On 2026-12-13 the owner asked to run the remaining phases without stopping and to decide alone; each phase is committed when done. Map tiles: backend tile proxy (B30). Review after Phase 6 done (Part I): role colours fixed, docs merged (14 to 6 files), small code files merged.**

- **Written for:** the AI agent that does the integration (one phase at a time), and the project team.
- **Goal:** replace the demo (sample data, "preview only" actions) with the real backend in `code/backend`, so every screen does what the backend really does and what `documentation/EcoRide x4.docx` (X4) requires.
- **Sources of truth, in this order:**
  1. The backend contract: `code/backend/docs/openapi.yaml`, `code/backend/docs/socket-events.md`, `code/backend/README.md` ("Connecting the apps").
  2. The owner's decisions: `documentation/backend-fixes.md` (F1–F52 and its Part C), Part B of this file, and `docs/DEFERRED_ISSUES.md`.
  3. X4's text (FR, NFR and UC numbers refer to it).
- **Not in this roadmap:**
  - backend phase B27 (the WhatsApp OTP sender): skipped in this iteration. In development the backend prints each code in its log, and the app never talks to WhatsApp, so nothing here depends on it;
  - the Vite admin dashboard;
  - deployment (HTTPS, server, backups: backend F17).

---

## Part A. Why the plan looks like this

An earlier draft had 18 phases, a hand-written fake backend for the Jest tests, a contract-test harness that parsed the server log, and a list of owner tasks to do up front. It was reviewed for practicality and simplified:

| Earlier draft                                                                                                                                | Now                                                                                                                                                                                                            | Why                                                                                                                                                                           |
| -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 18 small phases, some without a user-visible result (an "API foundation" phase with no screen using it)                                      | **12 phases, each a complete user journey** (a vertical slice), plus one optional phase (push)                                                                                                                 | Infrastructure is built together with its first real use, so it is tested by something real and never over-built. Fewer stops, and each one gives the owner something to try. |
| An in-memory fake of the backend's business rules for the Jest tests                                                                         | **A route table of canned answers** (`mockApi`), typed from the OpenAPI file                                                                                                                                   | A fake that re-implements the rules duplicates the backend and goes wrong in silence. Canned answers are short, and the generated types make a wrong shape a compile error.   |
| A harness that started the server and read the codes from its log; real time (a ride cannot be started in a test without waiting 75 minutes) | **Live tests reuse the backend's own end-to-end stack** (`code/backend/tests/helpers/e2e.js`: the real HTTP and Socket.io server on `ecoride_test`, a fake clock, the captured OTP codes, fake maps, `runJob`) | No backend change, no Docker, no log parsing, and time-dependent states (start window, 24-hour default) take one `clock.set`.                                                 |
| Exhaustive live tests per phase                                                                                                              | **A few live tests per phase:** the happy path and one or two key refusals                                                                                                                                     | The backend's 1298 tests already prove its rules. The app's live tests only prove that the app calls it correctly and understands the answers.                                |
| All 115 error codes translated in the first phase                                                                                            | **Each phase adds the codes its screens can receive**, with a generic message as the fallback; the final phase checks they are all there                                                                       | Small steps, nothing done long before it is used.                                                                                                                             |
| Notification texts written by hand                                                                                                           | **Generated from the backend's own catalogue** (`npm run api:sync`)                                                                                                                                            | Both languages already exist in `backend/src/notifications/catalog.js`.                                                                                                       |
| Demo cleanup saved for the end                                                                                                               | **Each phase removes its own screens' demo leftovers**                                                                                                                                                         | No dead code piles up, and every screen is finished in its own phase.                                                                                                         |
| A list of owner tasks to do before starting                                                                                                  | **Asked at the moment they are needed** (rule 7)                                                                                                                                                               | The owner is never blocked in advance, and the agent never waits for something it does not need yet.                                                                          |

---

## Part B. Decisions (recorded 2026-12-12)

Rule from the owner: **follow the established backend decisions; where none exists, the recommended solution.**

| #   | Topic                           | Decision                                                                                                                                                                                                                                                                          | Basis                                                  |
| --- | ------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| D1  | Password rule                   | Sign-up, reset and change: 8–64 characters, at least one letter and one digit. Login: not empty, at most 72. Replaces the app's DI-10 rule.                                                                                                                                       | backend-fixes Part C (owner decision)                  |
| D2  | Phone numbers                   | Jordanian mobiles only, as `backend/src/lib/phone.js` accepts them (`07…`, `9627…`, `009627…`, `+9627…`); shown as `+9627…`.                                                                                                                                                      | backend D5                                             |
| D3  | Change password while signed in | Current password and new password (`POST /me/password`); stay signed in. "Forgot password" keeps the code flow.                                                                                                                                                                   | F51                                                    |
| D4  | Elements nothing supports       | Remove the e-mail field, the two-factor switch, "Active sessions" (replaced by "Log out on all devices"), "Vehicle year" (replaced by plate, colour and seat capacity), and the "Safety" support category (replaced by the backend's 5 categories and an SOS button on the trip). | X4 and the OpenAPI file have none of them              |
| D5  | Support description             | 1–5000 characters (the backend's rule); the app's own 8-character minimum is dropped.                                                                                                                                                                                             | backend validation                                     |
| D6  | Map display                     | `react-native-maps` with OpenStreetMap tiles and the © OpenStreetMap credit; routes and addresses from the backend (OSRM, Nominatim).                                                                                                                                             | Recommendation (X4 names OpenStreetMap; no Google key) |
| D7  | Notifications screen            | The notifications received in this session, newest first, kept in memory; plus "needs action" items loaded from the backend (pending ratings, unpaid fares, pending requests).                                                                                                    | Recommendation (the backend stores no notifications)   |
| D8  | Push                            | **No push (owner, 2026-12-19, backend decision F59):** Phase 13 is cancelled. Notifications arrive in the app over the socket while it is open. (Before: Android push through a development build, no iPhone push.)                                                                                                 | Recommendation (Expo Go cannot receive FCM pushes)     |
| D9  | Demo device pass                | Commit the Android emulator results already recorded in `docs/DEVICE_CHECKS.md`; the empty rows are run on the real app in Phase 12.                                                                                                                                          | Recommendation (those screens are being replaced)      |
| D10 | Test data                       | Live tests and device checks use `ecoride_test` only, never `ecoride`.                                                                                                                                                                                                            | Project rule (CLAUDE.md)                               |
| D11 | New packages                    | Approved as listed in Part D, each installed in its phase with `npx expo install`.                                                                                                                                                                                                | Recommendation                                         |

---

## Part C. Rules for every phase

0. **Stay inside the plan.** Do only the steps of the current phase, or what the owner asked in the current message. Another library, service, provider, package, decision, business rule, refactor, file move or UI change on a screen the phase does not list needs the owner's "yes" first. When a step cannot be done as written, stop that step and ask in the report; never choose a workaround alone. A bug fix needed for a test or for the phase's own feature is allowed and listed. Ideas go to "Proposed, not done". The full rule is at the top of `CLAUDE.md`.
1. **One phase at a time.** Do every step of the phase without asking for approval in between. Then write the report (Part F), and **stop until the owner approves**.
2. **Definition of done** (the same for every phase):
   - `npm run typecheck`, `npm run lint` and `npm test` pass, with no test skipped or weakened;
   - `npx expo export --platform android` succeeds;
   - `npm run test:live` passes;
   - the device check passes;
   - the docs are updated (rule 9).

   A failing check is fixed before the report.

3. **Consistency check on every screen the phase touches.** Compare it with the backend and X4. Add what is missing, remove what nothing supports, make each validation match the backend, and replace every "sample", "preview" or "not connected" text with the real state. In the report, mark each change **necessary** (correctness, backend or X4) or **optional**. Optional changes are proposed, not made.
4. **Bilingual and RTL.** Every new text has English and Arabic (`tr(en, ar)`) and follows the RTL rules in `docs/ARCHITECTURE.md`. Backend error codes are translated in `src/api/errors.ts`; a raw server message is never shown.
5. **Keep the architecture.** Keep the providers in `src/state`, one screen per file, the route table, the drafts in `useAppState`, and no navigation library. New code goes only in the folders named in this file. Do not refactor unrelated code.
6. **No backend change.** If the app needs something the backend does not have, finish the rest of the phase, then report the gap with a proposal. Never patch the backend to make a test pass.
7. **Owner help, just in time.** When a step needs the owner (an account, a desktop app, the firewall, a phone, a decision this file does not cover):
   1. stop at that step;
   2. tell the owner what is needed, why the agent cannot do it, and the exact steps;
   3. wait.

   Meanwhile, finish any other step of the phase that does not depend on it. Part E lists the points where this is expected.

8. **Secrets and data.** The token lives only in `expo-secure-store`. Never log tokens, codes, passwords or phone numbers. Money is the backend's 2-decimal string, shown as `12.50 JOD` / `12.50 دينار`, with no float arithmetic. Times arrive in UTC and are shown in Jordan time (Asia/Amman). Dates sent to the backend are `YYYY-MM-DD` Jordan dates.
9. **Docs stay true.** Update whatever the phase changed in `docs/ARCHITECTURE.md`, `docs/DEFERRED_ISSUES.md`, `docs/SMOKE_TEST_CHECKLIST.md`, `CLAUDE.md` and `README.md`. Fill in this file's progress row and change log.
10. **UI parity golden.** It changes only through `npm run test:parity:update`; the report lists which screens and languages changed, and the owner's approval of the phase approves it.
11. **X4 changes.** When a phase decides something that differs from or adds to X4's text, add a row to Part H and list it in the report. Never edit the .docx.
12. **Git.** Since 2026-12-18 the whole project, this app included, lives in one repository: `Graduation-Project-EcoRide/EcoRide-Entire-Project-` (branch `main`). The earlier separate app repository (`FrontPrototype-EcoRide`) and the backend repository (`Backend-EcoRide`) are no longer used. Commit only when the owner authorizes it, and push only when asked.
13. **Role colours.** The passenger's UI is light green, the driver's dark green (teal) (`design/stitch-mockups`). New UI takes the role's colour from the base components or `useAccent()` / `color="accent"`; a fixed `palette.teal` or `tone="teal"` only on a driver-only screen. A passenger never sees driver teal (see ARCHITECTURE, Theme).
14. **Keep state true after a gap** (Part I-1). A screen that shows server data reloads it when it opens, when a related socket event arrives, after the socket reconnects and when the app comes back to the foreground.
15. **One action, one request.** A button that sends something is disabled while its request runs, and a refusal leaves the form as it was.

---

## Part D. How it is tested and checked

**1. Types (compile time).** `npm run api:sync` regenerates `src/api/generated/schema.d.ts` from `../backend/docs/openapi.yaml` (`openapi-typescript`, run through `npx` at a pinned version: it declares TypeScript 5 and this project uses 6, so it is not a project dependency), and from Phase 2 also `src/notifications/catalog.ts` from the backend's notification catalogue. The generated files are committed. The backend's own docs test keeps the OpenAPI file equal to its routes, so a request or answer of the wrong shape fails `npm run typecheck`. Smoke test S11 fails when the generated types fall behind the backend (a path of `openapi.yaml` or a code of `errorCodes.js` missing from them; skipped when `../backend` is absent). Canned answers in `__tests__/apiFixtures.ts` are part of the typecheck too.

**2. Smoke tests (`npm test`, no server).** They keep driving the real `App` through its UI, as today.

- **`mockApi`** (`__tests__/mockApi.ts`) replaces `fetch` with a table of canned answers, for example `mockApi.on('POST /auth/login', 200, { data: … })`. Answers are typed from `schema.d.ts`. An unexpected call fails the test.
- A small fake socket emitter lets a test push events.
- **`signIn(t, user?)`** in `__tests__/helpers.tsx` signs in through the real Login screen with mocked answers. Tests that only need to be signed in keep working when the login flow changes: when a phase changes how screens are reached, it updates the helper once.
- Each phase rewrites the smoke sections of the screens it integrates and leaves the others alone.

**3. Live tests (`npm run test:live`, real backend).**

- **Location and config:** `live/*.test.ts`, with their own Jest config (Node environment, one file at a time).
- **The stack:** each file starts the backend's stack with `require('../../backend/tests/helpers/e2e').startStack()`: the real Express app and Socket.io on a free port, `ecoride_test`, the fake clock (`clock.set`, `clock.advance`), captured codes (`otp.lastCode(phone)`), fake maps and `runJob`.
- **What runs:** the test points the app's own API module at the stack (`configureApi({ baseUrl })`) and runs the phase's journey through it. The admin decisions a journey needs (approve a top-up, a driver, resolve a ticket) are made with `stack.call` as the seed admins (`finance`, `verification`, `support`).
- **Cleanup:** `stack.stop()` rebuilds `ecoride_test`.
- **Requirements:** MySQL running and `code/backend` installed. If the stack does not load, stop and report (rule 6); do not change the backend.

**4. Device check (each phase, by the agent).**

- **Setup:** the Pixel 8 Android emulator with Expo Go, driven with the mobile tools, against the real backend on the test database: in `code/backend`, `DB_NAME=ecoride_test npm run dev`. The app's `EXPO_PUBLIC_API_BASE_URL` (in `code/frontend/.env.local`, git-ignored) is the server origin `http://10.0.2.2:3000` (the client adds `/api/v1`). One-time codes are read from the backend's log.
- **What to check:** the phase's journey in English and Arabic, with a screenshot of each new screen.
- **Time windows:** states that depend on the clock (the trip phase) are prepared with `node live/tools/shift-ride.js <rideId> <minutes>`. It moves a ride's departure time on `ecoride_test` only, and refuses any other database.
- **Cleanup:** `npm run db:reset -- ecoride_test --seed` in `code/backend` afterwards.

The iPhone is checked once, in Phase 12 (the owner, notified then).

**Packages** (all work in Expo Go on SDK 58, except `expo-dev-client` and the push part of `expo-notifications`):

| Package                                  | Phase | Why                                                                                 |
| ---------------------------------------- | ----- | ----------------------------------------------------------------------------------- |
| `openapi-typescript` (run with `npx`, not installed) | 1 | Types from the backend's OpenAPI file.                                     |
| `expo-secure-store`                      | 1     | The login token, encrypted.                                                         |
| `socket.io-client` 4.x                   | 2     | Live events, chat, GPS (the backend runs Socket.io 4).                              |
| `expo-image-picker`                      | 3     | Profile photo, CliQ proof, support evidence.                                        |
| `expo-file-system`                       | 3     | **Added in Phase 3, approved.** Uploading a file: Expo's fetch cannot send React Native's old `{ uri, name, type }` file object, it needs a `File` (also used for the CliQ proof, driver documents and support evidence). |
| `expo-image`                             | 3     | **Added in Phase 3, approved.** Shows private photos: it sends the `Authorization` header, which React Native's `Image` did not send in Expo Go (found on the device); it also caches, for the lists of driver photos later. |
| `@react-native-community/datetimepicker` | 4     | Transfer time, expiry dates, departure, search date.                                |
| `expo-document-picker`                   | 5     | **Installed in Phase 5.** Driver documents may be PDF. Used with `copyToCacheDirectory: false` (see Phase 5 as built). |
| `expo-location`, `react-native-maps`     | 6     | **Installed in Phase 6** (`expo install`). Places, current location, the map; GPS tracking in Phase 9. Both are in Expo Go. |
| `expo-task-manager`                      | 9     | GPS in the background during a ride (the backend requires the permission to start). |
| `expo-notifications`, `expo-dev-client`  | 13    | The native FCM token and the development build.                                     |

---

## Part E. Points where the owner will probably be asked (rule 7)

For awareness only: nothing has to be done now. The agent asks at the moment, with the exact steps.

| Phase                     | What may be needed                                                                                                                                                            | Why the agent cannot do it                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 6 and later device checks | Open Docker Desktop (the map containers run in it; it is not running now).                                                                                                    | A desktop app the user starts.                                                       |
| 9                         | Only if background location does not work in Expo Go: approve a local Android development build (`npx expo run:android`, using the Android SDK and JDK 25 already installed). | A new way of running the app; a build failure may need the owner's machine settings. |
| 12                        | The iPhone walk-through. On the PC: allow inbound TCP 3000 for Node.js on Private networks in Windows Defender Firewall.                                                      | Needs the phone, and administrator rights.                                           |
| 13                        | ~~Firebase console: add the Android app `com.ecoride.mobile` and download `google-services.json`.~~ Not needed: push dropped (F59).                                                                               | Needs the owner's Google account.                                                    |
| Any                       | A question this file does not answer.                                                                                                                                         | Owner decision.                                                                      |

---

## Part F. Progress, report and change log

| Phase | Title                              | State       | Date approved | Checks | Notes                                                 |
| ----- | ---------------------------------- | ----------- | ------------- | ------ | ----------------------------------------------------- |
| 1     | Foundation and sign-in             | approved    | 2026-12-12    | smoke 471/471, perf 17/17, live 6/6, typecheck, lint, export | Approved with the next-phase instruction. Live-test cleanup needs the MySQL root password (open, see Phase 2 notes) |
| 2     | Live connection and notifications  | done, waiting for approval | | smoke 503/503 (13 todo), perf 17/17, live 4/4, typecheck, lint, export | Live-test cleanup blocked: MySQL root login refused with the password given in chat and with the one in `.env` (owner) |
| 3     | Profile and account                | done, waiting for approval | | smoke 550/550 (13 todo), perf 16/16, live 21/21, typecheck, lint, export | Found on the device: Expo's fetch and Image needed two packages not in the plan (see Part D) |
| 4     | Wallet                             | approved    | 2026-12-12    | smoke 626/626 (13 todo), perf 16/16, live 29/29, typecheck, lint, export | Approved with the golden changes (wallet, driver-home, home in Arabic). Open check: pull to refresh |
| 5     | Driver application                 | done, waiting for approval | | smoke 662/662 (13 todo), perf 16/16, live 36/36, typecheck, lint, export | Found on the device: Expo Go cannot read the document picker's cache copy (see Phase 5 as built). Wallet pull to refresh verified |
| 6     | Maps and offering rides            | approved    | 2026-12-13    | smoke 710/710 (13 todo), perf 16/16, live 42/42, typecheck, lint, export | Approved by the owner moving on to Phases 7-8 (2026-12-13); the map tile source (DI-37) is deferred to Phase 9 by the owner |
| 7     | Booking: search, request, accept   | approved    | 2026-12-13    | see Phase 8 | Approved with Phase 8 by the owner (2026-12-13, "commit everything") |
| 8     | Chat                               | approved    | 2026-12-13    | smoke 788/788 (13 todo), perf 16/16, live 53/53, typecheck, lint, export | Approved and committed (155be6a) |
| 9     | The trip                           | done        | 2026-12-13    | smoke 812/812 (13 todo), live 55/55, typecheck, lint | Run without stopping on the owner's instruction (2026-12-13). The map tiles go through the backend tile proxy (B30, F53; DI-37 closed). Device: in the Phase 12 pass |
| 10    | After the trip: pay, rate, history | done        | 2026-12-13    | smoke 836/836 (13 todo), live 59/59, typecheck, lint | Run without stopping (owner, 2026-12-13). Cash: both driver buttons shown (no field says the passenger confirmed) |
| 11    | Safety and support                 | done        | 2026-12-13    | smoke 854/854 (13 todo), live 62/62, perf 16/16, typecheck, lint | Run without stopping (owner, 2026-12-13). No-show dispute: the server checks the 48-hour window (no `disputeUntil` field) |
| 12    | Final pass                         | done        | 2026-12-13    | smoke 856/856 (13 todo), live 69/69, perf 16/16, typecheck, lint, api:check | Run without stopping (owner, 2026-12-13). The emulator pass is done; the iPhone and physical-Android rows are the owner's (DEVICE_CHECKS, "Integration final pass") |
| 13    | Push notifications (optional)      | cancelled   |               |        | Cancelled by the owner on 2026-12-19 (F59): no push; in-app notifications only |

**Report after every phase:**

```
## Phase N report: <title>
Status: Done / Done with a blocked step (which, and what the owner must do)
Files: | File | Change | Why |
Screens: <screen> - necessary: … / optional proposals: …
Backend calls now used: …
UI parity golden: screens and languages changed (or "unchanged")
Checks: typecheck / lint / smoke X passed, Y todo / export / live X passed / device: Android emulator EN+AR
Deferred issues: opened / closed
X4 changes: new Part H rows (or "none")
Outside the plan: "none", or each change not in the phase's steps (file, what, why), for the owner to accept or refuse
Proposed, not done: ideas and improvements noticed (not built)
Proposed commit: <message>
Next: Phase N+1, waiting for approval
```

**Change log** (one line per approved phase):

- **Phase 1 (2026-12-12):** the API layer (`src/api/`: client, generated types, error texts, auth calls, token store), real sign-up, OTP, login, unlock, forgot password, stored session and logout; backend password and phone rules; mock backend and live tests; `lastMode` at startup (DI-29), `tsconfig` without Node types (DI-30). Necessary: all of it (demo texts removed from the auth screens). Optional, not done: show/hide password.
- **Phase 2 (2026-12-12):** the Socket.io connection (`src/realtime/`), the notification texts generated from the backend (`src/notifications/`), the real Notifications screen, the unread dot and the maintenance banner on the home screens, the Jordan-time greeting (DI-13), rejection reasons shown as text, the Settings row text. Necessary: all of it. Optional, done because trivial: the "New" marker stays while the list is open and everything counts as read when the user leaves it. Optional, proposed: show the time of each notification (needs Phase 4's date formatting).
- **Phase 3 (2026-12-12):** the account in `src/api/me.ts`, `UserPhoto`, a real Personal information screen (photo, name, phone change, ratings), Password and security (change password, log out everywhere, delete account), the role switch through the backend, and three new screens (`changePassword`, `changePhone`, `deleteAccount`). Necessary: all of it, and two packages the device showed were needed (`expo-file-system`, `expo-image`). Optional, proposed: take the photo with the camera, not only from the library; copy for the e-mail field (none, it is removed).
- **Review after Phase 3 (2026-12-12, Opus):** fixed a race that could sign the user out right after a password or phone change (the server closes this device's socket and revokes the old token before answering; the socket reconnected with the old token and the refusal ended the session; a stale `back()` then left the screen signed in over an empty session). Now `withTokenRotation` and a "replaced socket stays closed" guard; smoke U2c and a live test reproduce it (U2c fails without the fix). Also: logout no longer shows "Your session ended" when the token was already revoked (A28b); uploads get 60 s instead of 15 s; a stored session refused at startup still says "Your session ended". Necessary: all of it.
- **Phase 5 (2026-12-12):** the driver application, status, renewal and vehicle change (`src/api/driver.ts`, `src/driver/`, three forms), the public settings (`src/api/settings.ts`), the Settings row and the Driver home banner follow the status, the document picker (`expo-document-picker`). Closes DI-27 and the Vehicle year part of DI-32. Necessary: all of it. Optional, not done: opening a submitted document back to the user; showing the time left before re-verification.
- **Review after Phase 6 (2026-12-13, Opus):** audit of Phases 1-6 against their steps (all built; fixed: "Demo preview · no backend connected" on Home, "Driver preview" on Driver home, "Become a driver" as the title of an approved driver profile); role colours fixed across the app (passenger light green, driver teal: `useAccent`, rule 13; golden changed for 22 screens in both languages); the plan reviewed (Part I, rules 14-15, Phase 7 step 0, Phase 12 step 5); files reduced: docs 14 to 6 (REFACTORING_HISTORY, DEVICE_CHECKS, NAVIGATION into ARCHITECTURE), `src/hooks.ts`, `src/places/location.ts`, `src/driver/rides.ts`, `src/components/pickFile.ts`, the event lists into their hooks, `RealtimeConnection` into `useSocket.ts`, `__tests__/mockDevice.tsx`.
- **Phases 7 and 8 (2026-12-13):** the booking handshake and the chat. Step 0: `useServerData` (reload on open, on socket events, on notifications, after a reconnect and on return to the app) and `onReconnect`; the four earlier data hooks moved onto it with their tests unchanged. Passenger: `src/api/bookings.ts`, a real Find a ride (map search places, a day today to +7, rides with the driver, vehicle, seats and fare range, "No rides found" with `alternativeTimes`), Ride details (public ride, driver profile and reviews, map, wallet or cash, the deposit, the request and its refusals), the real Booking screen (pending with the time left, accepted with the plate, end states with the reason, payment change, cancel with its cost), real Home bookings. Driver: `src/api/requests.ts`, Passenger requests (accept, reject with a reason), My ride passengers (remove with the cost, message). Chat: `src/api/chat.ts`, the Messages list, a new `conversation` screen (history by pages, live `chat:message`, 1-1000 characters counted as the backend counts, "Chat closed"). Notifications of the booking family open the booking, the requests or My ride; `CHAT_MESSAGE` opens the conversation. Necessary: all of it. Optional, not done: pending counts on the Driver home cards, a Messages tab for the passenger.
- **Phase 6 (2026-12-13):** places and routes (`src/api/geo.ts`, `src/places/`: `PlaceField`, current location, the planned route), the map (`RideMap`, replaces `MapPreview`), the driver's rides (`src/api/rides.ts`, `src/driver/rides.ts`), a real Create ride form with stops, departure and seats checks and the route preview with the estimated fare, Driver home listing the real upcoming rides, a new My ride screen (details, edit, cancel with its cost), the driver Map tab showing the next ride, and Settings → Location services showing the real permission. Necessary: all of it. Optional, not done: pending-request counts on the Driver home cards (the list does not carry them; they are on My ride), a map the user can pan inside a form.
- **Phase 4 (2026-12-12):** the wallet in src/api/wallet.ts and src/wallet/, formatting and reason texts shared (format.ts, reasons.ts), DateTimeField and pickImage, a real Wallet screen (balances, CliQ top-up, withdrawal, ledger) and real balances on both homes. Necessary: all of it. Optional, proposed: show a top-up proof back to the user; a transfer time that defaults to now.

---

**Open checks (built, not yet verified; each is closed in the phase named, and recorded in DEFERRED_ISSUES):**

| What | Why it is open | Verified in |
| ---- | -------------- | ----------- |
| *(none)* | Pull to refresh on the Wallet was verified in the Phase 5 device check: a swipe down on the open Wallet sent a new `GET /wallet` (DI-36 closed). | |

---

## Part G. Order and dependencies

```
1 ─► 2 ─┬─► 3 ─► 5 ─┐
        ├─► 4 ──────┼─► 6 ─► 7 ─► 8
        │           │         └─► 9 ─► 10
        │           │              └─► 11
        └─► 13 (optional, any time after 2)
1–11 ─► 12
```

- Each phase uses only what earlier phases built, so the order 1–12 never waits on later work.
- Live tests create their own data through the API (for example, Phase 7 creates a ride as a seed driver), so no phase needs a later screen.

---

## Part H. Changes for the owner to make in X4 (requirements document), later

Kept like `documentation/backend-fixes.md` section 5, which points here. **Do not edit the .docx during the integration.** Whenever a phase decides something that differs from, or adds to, what X4 says, the agent adds a row here and lists it in the phase report ("X4 changes"). The owner applies them to the document at the end.

| #  | Where in X4                                | Change                                                                                                                                                                                                                                                    | Decision or phase                  |
| -- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| H1 | FR06, UC-ER-01 step 2, FR25, NFR03          | State the password rule: 8 to 64 characters with at least one letter and one digit. State that a phone number must be a Jordanian mobile (`07X…`, `9627…`, `+9627…`), stored as `+9627XXXXXXXX`. X4 has neither rule today.                          | D1, D2 (backend decisions), Phase 1 |
| H2 | UC-ER-02 (Login), main flow step 4          | Say that the last-used mode is stored on the server (switching mode saves it), so the right home opens after a logout, a reinstall or a new device. Optional: say the app shows the attempts left before the 5-failure lock.                                 | Phase 1                            |
| H3 | UC-ER-11, NFR04, scope and limitations      | Push notifications on iOS need the Apple Developer Program (paid) and an APNs key. In the delivered project push works on Android only; on iOS the same events arrive as in-app notifications while the app is open (Socket.io). Add this to the limitations. | D8, Phase 13                       |
| H4 | UC-ER-11                                    | Add: the Notifications screen lists the notifications received in the current session (newest first); no notification history is stored on the server. A maintenance broadcast also shows a banner on the home screen until it is dismissed.                  | D7, Phase 2                        |
| H5 | UC-ER-07, FR25                              | Add "log out on all devices" to the profile and settings options (the backend has it: F20, `POST /auth/logout-all`); the role switch is offered only to an approved (or suspended) driver.                                                                  | Phase 3                            |
| H6 | FR01, FR13, UC-ER-15, UC-ER-18               | State the driver application fields: plate (capital letters, digits and "-", up to 15), vehicle model, colour, electric or hybrid, seats 2 to 9 (the driver included), driving licence and vehicle licence each with an expiry date after today, insurance, the terms. Documents are a photo (JPEG or PNG) or a PDF, up to 5 MB. A renewal sends one or both licences; a vehicle change sends the vehicle, its licence and the insurance; only one of renewal and vehicle change can wait at a time, and no new rides can be offered while a vehicle change waits. There is no "vehicle year". | Phase 5                            |
| H7 | FR14, UC-12, UC-13, UC-22, UC-24, FR18, FR24 | State the ride rules the app and the backend apply: the departure is 90 minutes to 7 days ahead; seats 1 to the vehicle's seats minus the driver; at most 5 stops, in order, each adding at most 15 km to the route; at most 4 active rides; the driver's available balance at least the driver minimum; no overlap with another ride or an accepted booking; not after the re-verification date; no new rides while a vehicle change waits. The fare shown while offering is an estimate (rate × km of the whole route). After a passenger is accepted only the seats can change, and only upwards. Cancelling is free 12 hours or more before departure, otherwise the driver pays 1.00 JOD to each accepted passenger. | Phase 6                            |
| H8 | FR07-FR10, FR15, UC-03, UC-04, UC-14 | State the booking rules the app shows: a seat request holds the 1.00 JOD deposit from the wallet; at most 3 pending requests per passenger and 8 per ride; a ride found must leave in 60 minutes or more and pass within the match radius (1 km) of both points, in that order; a pending request expires after 12 hours or 30 minutes before departure; the passenger cancels free within 15 minutes of the acceptance (while the ride is 60 minutes or more away) or 9 hours or more before departure, otherwise the deposit goes to the driver; wallet or cash can change until the fare is paid; a driver removes an accepted passenger free within 10 minutes of the acceptance, otherwise pays 1.00 JOD compensation. | Phase 7 |
| H9 | FR23, FR11 | State the chat rules: it opens when the driver accepts and closes when the passenger boards or the booking ends (the history stays readable); a message is 1 to 1000 characters (an emoji counts as one) and is kept for one month; the push notification shows the sender's own words, not translated. | Phase 8 |

---

## Part I. Review of the plan (2026-12-13, after Phase 6)

What a second look at Phases 1 to 6 and at common practice for joining a mobile frontend to an existing backend changes in the plan. Items already built (typed client generated from OpenAPI, one error-code table, socket events that only trigger a reload, live tests against the real stack, a UI golden) are kept as they are.

1. **Resync after a gap (adopted: Phase 7 step 0, rule 14).** Socket.io reconnects by itself but does not replay missed events, and rooms are not restored (backend `docs/socket-events.md`). Today a screen reloads on open and on its events only, so after a lost connection or a phone that slept, a balance or a ride can stay stale until the user leaves the screen. Reload on reconnect and on foreground.
2. **One loading pattern (adopted: Phase 7 step 0).** `useWallet`, `useLedger`, `useDriverProfile` and `useUpcomingRides` repeat the same load / reload / event / error code. One small helper removes the repetition and makes rule 14 one change instead of one per screen. A library (TanStack Query) would do the same and more (cache, retries, dedupe); it is not taken now because the app has no shared cache need yet and every new dependency must pass Expo Go and the golden. Re-judge in Phase 12.
3. **Contract drift (adopted: Phase 12).** S11 already fails when a path or code is missing; Phase 12 adds "`api:sync` leaves no diff", so a change of shape is caught too.
4. **Map tiles (open decision, DI-37).** Decide before Phase 9, which is the phase that depends most on the map.
5. **CI (adopted: Phase 12).** Typecheck, lint, smoke and perf need no server and run in a minute or two: run them on every push.
6. **Repeatable device flows (proposed, optional).** The device checks are done by hand through an emulator that is slow to drive. A few Maestro flows (YAML, run against Expo Go) for sign-in, top-up and offering a ride would make the Phase 12 device pass repeatable. Optional; decided by the owner in Phase 12.
7. **Role colours (done 2026-12-13, rule 13).** The base components defaulted to driver teal and the tab bar to passenger green, so the passenger UI was mostly teal and shared screens did not follow the role. Fixed with `useAccent()`; see ARCHITECTURE, Theme.

---

## Phase 1. Foundation and sign-in

**Goal.** A clean baseline, the API layer, both test kinds, and real authentication: sign up with a code, login, login unlock, forgot password, staying signed in, logout (FR06, UC-01, UC-02, NFR03).

**Needs.** Nothing.

**Steps**

1. **Baseline.**
   - Fix the failing smoke test S1: 13 files are CRLF in the working copy because this repo's `core.autocrlf` is `true`. Run `git config core.autocrlf false`, then `git checkout -- <those files>` (git shows them as unchanged, so nothing is lost).
   - Commit `docs/DEVICE_CHECKS.md` as recorded (D9), with a top note that the empty rows move to Phase 12.
   - Mark the local `FrontEnd_Refactoring_Plan.md` (project root) as finished, pointing here.
   - Confirm all 20 smoke suites pass before going on.
2. **API layer** (`src/api/`):
   - `npm run api:sync` and `schema.d.ts` (Part D).
   - `client.ts`, `apiRequest(method, path, { body, query, form })`:
     - base URL: the server origin from `EXPO_PUBLIC_API_BASE_URL`, read at each request (live tests set it in Node); the client adds `/api/v1`;
     - JSON or multipart, `Authorization: Bearer` from the session, a 15-second timeout;
     - returns `{ data, meta }`, or throws `ApiError { status, code, details }`; a network failure is code `NETWORK_ERROR`;
     - a 401 calls the registered sign-out handler.
   - `errors.ts`: the English and Arabic text of the codes this phase can receive, and a generic fallback.
   - (Moved when built: `format.ts` goes to Phase 4, where money is first shown from the backend, and `settings.ts` to Phase 5, where the driver minimum is first needed. `GET /settings/public` needs a signed-in user, so it cannot load at startup. Nothing is built before something uses it.)
3. **Test kits:** `mockApi`, `signIn`, the fake socket (empty for now), `npm run test:live` with the live Jest config (Part D).
4. **Session.**
   - `SessionContext` keeps the token (`expo-secure-store`) and `me`. `userName`, `phone` and `isDriver` are derived from `me` (`lastMode === 'driver'`), so existing screens keep working.
   - **At startup:** stored token → `GET /me` → Home or Driver home by `lastMode` (closes DI-29), and a plain loading view meanwhile. A missing or rejected token opens Login.
5. **Screens.**
   - **Sign up:** name 2–100, phone (D2), password (D1) → `POST /auth/register` → OTP → `POST /auth/register/verify` → signed in. `PHONE_ALREADY_REGISTERED` offers Login.
   - **OTP screen:** the resend wait comes from `resendAfterSec`; resend → `POST /auth/otp/resend` with the right purpose; the server's errors are shown (wrong or expired code, too soon, daily limit, rate limit).
   - **Login:** `POST /auth/login`. A wrong password shows `attemptsLeft`. `LOGIN_LOCKED` → code (purpose `login_unlock`) → `POST /auth/login/unlock` → Login. `ACCOUNT_NOT_VERIFIED`, `ACCOUNT_SUSPENDED` and `ACCOUNT_BANNED` show their messages.
   - **Forgot password:** phone → `POST /auth/password/forgot` → OTP (the code is kept, not checked yet) → new password → `POST /auth/password/reset { phone, code, newPassword }`. A bad code goes back to the OTP step. The texts never say whether the number has an account (F29).
   - **Logout:** `POST /auth/logout`, then clear secure storage and the local state (the language is kept).
   - **Phone fields:** placeholder `07X XXX XXXX`.
6. `src/services/ecoRideApi.ts`: remove the "no backend contract" text. `demoOnly` and `integrationStatus` (now saying the screen is not connected yet) stay only for screens not integrated yet.

**Screens checked.** Login, Sign up, OTP, Forgot password. Remove: the demo notices ("OTP delivery is not configured", "any five digits continue", "lock status requires the backend", "Password recovery is not connected", "details stay on this device") and `DemoBadge` on Login. Align: the password and phone rules (the K boundary tests change).

**Tests.**

- Smoke: sections A, B, P, R and T rewritten with `mockApi`, and K updated; `signIn` used everywhere else.
- Live:
  - register → `otp.lastCode` → verify → `GET /me`;
  - a seed user logs in (`+962791000003`, `Test@1234`);
  - 5 wrong passwords → locked → unlock → login;
  - forgot → reset → login with the new password.
- Device: sign up with the code from the backend log; log out and in; close and reopen the app (still signed in); repeat in Arabic.

---

## Phase 2. Live connection and notifications

**Goal.** The socket connection every later phase uses, and a real Notifications screen (UC-11 inside the app).

**Needs.** Phase 1.

**Steps (as built)**

1. `src/realtime/`:
   - `socket.ts`: connects with `auth: { token }` after sign-in and disconnects on sign-out (`RealtimeConnection` in `App.tsx`); `connect_error` `UNAUTHENTICATED` ends the session like a 401; a socket the server closed (revoked token) is opened again, which then fails the same way. Socket.io reconnects by itself.
   - `useSocketEvent(event, handler)`.
   - **Moved to the phases that use them** (nothing is built before something uses it): `onReconnect` and `joinRide` / `leaveRide` with the acknowledgements, to Phase 7 (first live ride and booking updates) and Phase 9 (ride rooms and GPS).
2. `src/notifications/generated/catalog.ts`: the backend's English and Arabic text for all 56 types, generated by `npm run api:sync`; `describe.ts`: the text (rejection reason codes shown as text in the language in use), an icon and the screen a card opens. A type whose screen is built in a later phase opens the user's home; the targets completed so far are the Wallet (top-ups, withdrawals, debts), Become a driver (driver, renewal, vehicle, re-verification) and Help and support (tickets); `CHAT_MESSAGE` opens Messages. Each later phase points its types to its new screens.
3. `NotificationsContext`: this session's notifications (newest first, at most 100, per user, in memory) and the unread count.
4. **Notifications screen:** the real list, a "New" marker while the list is open (all read when the user leaves it), "No notifications yet" when empty, and a note that the list shows what arrived since the app opened (D7).
5. **Home and Driver home:** the bell dot (`UnreadDot`, also on the header bell) only while something is unread; the greeting follows the Jordan time of day (closes DI-13).
6. A `MAINTENANCE` notification also shows a banner on Home and Driver home until it is dismissed (`MaintenanceBanner`).
7. Settings: the Notifications row no longer says "Example activity".

**Screens checked.** Notifications, Home and Driver home (headers, bell, banner), Settings. Removed the sample alerts, "push delivery is not connected", the always-on dot and the static greeting.

**Tests.** Smoke section U (33 tests: socket lifecycle, refused and revoked sessions, dot, list, order, cap, unknown types, reasons, targets, per-user list, banner, greeting); `__tests__/mockSocket.ts` is the fake connection. Live (`live/realtime.test.ts`, 4 tests): a notification sent by the server arrives; a top-up rejected by Finance arrives as `TOPUP_REJECTED` with its reason; a refused token and a revoked session are reported. Device (Android emulator, English and Arabic): a top-up rejected through the API lit the bell dot live, the list showed the text (reason translated), the card opened the Wallet and the dot cleared after leaving the list.

---

## Phase 3. Profile and account

**Goal.** Manage profile (UC-07), phone change and account deletion (FR25, UC-23), change password (D3), log out everywhere, the role switch.

**Needs.** Phase 2.

**Steps (as built)**

1. **`src/api/me.ts`:** name (`PATCH /me`), photo (`PUT` and `DELETE /me/photo`), mode (`PATCH /me/mode`), password (`POST /me/password`), phone (`POST /me/phone/otp`, then `POST /me/phone`), deletion (`POST /me/deletion/otp`, then `DELETE /me`), `POST /auth/logout-all`. `GET /users/{id}/profile` is left to the phase that shows other people (Phase 7). Session additions: `setUser`, `replaceToken`, `photoVersion`; `useEndSession` is the shared "back to Login with everything reset".
2. **`UserPhoto`** (`src/components/UserPhoto.tsx`): the photo through `expo-image` with the `Authorization` header and a `?v=` version, or the initials when there is none or it cannot load. Used in Settings and Personal information; later phases use it for other people.
3. **Personal information:** the photo (Add or Change from the library with a square crop, JPEG or PNG up to 5 MB, checked on the phone and by the server; Remove), the name with Save (2 to 100 characters, off until it changes), the phone with "Change phone number", and the ratings (as a passenger; as a driver for a driver). The e-mail field is gone (D4).
4. **Password and security:** Change password (own screen: current, new, confirm; the server answers with a new token and the session continues), Log out on all devices (asks first), Delete account (own screen: password, code; refusals shown, with a link to the Wallet for money or a negative balance). The two-factor switch and Active sessions are gone (D4). The `resetReturn` / `restoreStack` detour was removed.
5. **Change phone number** (own screen): new number and password, a code sent to the NEW number, the code; the answer is a new session.
6. **Settings:** the role row only for an approved or suspended driver (`PATCH /me/mode`; `DRIVER_NOT_APPROVED` opens Become a driver); the profile card shows the photo; the "server confirmation" notice is gone. **Deviation:** the roadmap said "a user with a driver profile"; a pending or rejected application has no role row, because the backend would refuse it. "Apply to drive" stays for everyone until Phase 5 turns it into the application status.

**Screens checked.** Settings, Personal information, Password and security, and the three new screens. Removed the e-mail field, the two-factor switch, Active sessions, the demo photo note and the "preview" texts; the Security row text no longer mentions sessions.

**Tests.** Smoke: sections D, H, M, Q rewritten and a new section V (account, 47 tests), with fakes for the photo library (`mockImagePicker`), the file (`mockFile`) and a recording `FormData`. Live (`live/account.test.ts`, 11 tests): name, photo upload and authenticated fetch, a refused file type, password change (old token dead), phone change, deletion, deletion refused with money in the wallet, role switch, log out everywhere. Device (Android emulator): a photo picked from the gallery and cropped, shown in Settings and Personal information; a name change; a password change that kept the session; log out everywhere; logging in with the new password; the Arabic layout. **Two device findings** (both fixed): Expo's fetch refused the old file object (now a `File` from `expo-file-system`), and React Native's `Image` did not send the `Authorization` header in Expo Go (now `expo-image`).

---

## Phase 4. Wallet

**Goal.** Real balance and ledger, CliQ top-up (FR03, closes DI-28), withdrawal (UC-21, F52).

**Needs.** Phase 2 (Phase 3 for the image picker).

**Steps (as built)**

1. **`src/api/wallet.ts`:** `GET /wallet`, `GET /wallet/transactions` (20 rows a page), `POST /wallet/topups` (multipart, the proof as a `File`), `POST /wallet/withdrawals`. **`src/api/format.ts`** (moved here from Phase 1): money as `12.50 JOD` / `12.50 دينار`, a signed ledger amount with a real minus sign, Jordan date and time. **`src/api/reasons.ts`:** the rejection reason codes as text, moved out of the notifications so the ledger shares them. `amountToCents` reads an amount as text (no float arithmetic).
2. **Wallet card** (Wallet, Home, Driver home): the available balance in large type; on the Wallet also balance, on hold and "you can withdraw". A dash while loading or when the server cannot be reached (never a sample number); a negative balance explains that a top-up settles it, with the drivers owed paid first. Home and Driver home use `useWallet()`.
3. **Top-up** (own card, drafts kept in the app state, cleared after sending and at logout): the amount (1.00 to 500.00), the CliQ reference (letters, digits and "-", up to 50), the transfer time (`DateTimeField`: the system date dialog, then the time dialog on Android, the compact picker on iOS; future days are not selectable) and the proof screenshot (`pickImage`, JPEG or PNG up to 5 MB, no crop). Result: "Top-up request sent. It is waiting for review." `CLIQ_REFERENCE_USED`, `FILE_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE` and `TRANSFER_TIME_IN_FUTURE` each have their own message and keep the form.
4. **Withdrawal** (opens from "Request withdrawal"): the amount, the full legal name (four names) and the CliQ alias. The 1.00 JOD rule and F52 (the whole balance may be withdrawn) are written on the form and explained when `MIN_BALANCE_MUST_REMAIN` comes back; `AMOUNT_EXCEEDS_WITHDRAWABLE` and `NEGATIVE_BALANCE` too. A driver left under the minimum gets the `BELOW_DRIVER_MINIMUM` warning with the amount of the minimum.
5. **Activity:** the ledger with a title by type and direction, the signed amount, the Jordan date and the reference; "Waiting for review" and "Rejected" with the reason as text; Load more; "No activity yet". The wallet and the ledger reload when a money notification arrives (`TOPUP_*`, `WITHDRAWAL_*`, `DEBT_RECOVERED`, `FARE_*`, and the cancellation and dispute types that move money) and on pull to refresh (`PageScroll` got `onRefresh`).

**Screens checked.** Wallet, and the wallet cards of Home and Driver home. Removed the sample balances (12.50, 124.50), the sample transactions and the "Preview" texts; the K9 amount boundaries moved to section W. Deviation from the roadmap: the new fields are drafts in the app state (so a half-filled form survives leaving the screen, like the other forms).

**Tests.** Smoke: section W (76 tests) and rewritten D1 to D3; `mockDatePicker` is the fake of the native date dialogs. Live (`live/wallet.test.ts`, 7 tests): an empty wallet; a top-up pending, then approved by Finance with `TOPUP_APPROVED` on the socket and the balance up; the same reference refused while pending or approved and allowed again after a rejection; a future time and a non-image refused; a withdrawal leaving under 1.00 refused and the whole balance held (F52); the four-name rule; paging. Device (Android emulator): the card's real numbers, the system date and time dialogs, the gallery proof, a real top-up approved through the admin API with the balance updating by itself, the ledger, and the Arabic Wallet with the withdrawal form.

---

## Phase 5. Driver application

**Goal.** Apply to drive with everything the backend and X4 ask for (FR01, FR13, UC-15; closes DI-27), the application status, renewal and vehicle change.

**Needs.** Phase 3 (role switch, image picker), Phase 4 (date picker).

**Steps**

1. **`src/api/driver.ts`:** `GET /driver/profile`; `POST /driver/application`, `/renewal` and `/vehicle-change` (multipart). **`src/api/settings.ts`** (moved here from Phase 1): `GET /settings/public` (deposit, driver minimum, rates, commission), loaded after sign-in into a small `SettingsContext`; used for the driver minimum here and the deposit and rates in Phases 6 and 7.
2. **Application form:**
   - plate: capitals, digits and `-`, up to 15;
   - model: 1–60;
   - colour: 1–30;
   - type: electric or hybrid;
   - seat capacity: 2–9;
   - driving licence and vehicle licence: each a file (photo or PDF) with its expiry date;
   - insurance: a file;
   - the terms.

   Remove "Vehicle year" (D4).

3. **Status** (in Settings and at the top of Driver home):
   - pending;
   - rejected, with the reason translated and "Apply again";
   - approved, with the re-verification date (the role switch is enabled);
   - suspended, with "Send renewed documents";
   - a vehicle change waiting.

   It refreshes on `DRIVER_*`, `RENEWAL_*` and `VEHICLE_CHANGE_*`.

4. **Renewal:** one or both licences, each with its new expiry date. **Vehicle change:** the vehicle fields, the vehicle licence and the insurance; show that no new rides can be offered while it waits. `REVERIFY_REMINDER` opens the driver screen, which shows the status with the "Send renewed documents" button (deviation: one step instead of a direct form, because the screen already offers the renewal and a suspended or waiting state must be seen first).

**Screens checked.** Become a driver, the Settings row, the top of Driver home (section E). Remove the "preview" document controls.

**Tests.**

- Live:
  - a fresh user applies (PNG and PDF) → `verification` approves → `DRIVER_APPROVED` → `PATCH /me/mode` driver works;
  - a rejection with `DOCUMENT_EXPIRED` shows its reason;
  - a renewal and a vehicle change are accepted as pending.
- Device: apply with a picked PDF; the approval arrives live.

**As built (Phase 5).**

- New: `src/api/driver.ts`, `src/api/settings.ts` (+ `SettingsProvider`), `pickDocument` (`src/components/pickFile.ts`), `src/driver/` (`useDriverProfile`, `DriverStatusSync`, `DriverStatusBanner`, `driverEvents`), `src/screens/driver/driverForms.tsx` and `driverFormParts.tsx`. `DriverApplyScreen` is now status-driven: not applied -> the form; pending; rejected (reasons, Apply again); approved (vehicle, re-verification date, wallet minimum, Send renewed documents, Change vehicle); suspended (Send renewed documents only). While a renewal or a vehicle change waits, no new request can be sent.
- Settings row follows the status (Apply to drive / Driver application / Driver profile). Driver home shows a banner for a suspension or a waiting vehicle change.
- Removed: Vehicle year, "preview" document controls, `REQUIRED_DOCUMENT_COUNT`, `documentsPreviewed`. Drafts in the app state: plate, model, colour, seats, the three documents and the two expiry dates; they are cleared after a successful send and by logout. Renewal and vehicle change keep their own state in the screen.
- Validation (in `src/validation.ts`, same as the backend): plate capitals, digits and `-` up to 15 (typed in lower case is sent in capitals); model 1-60; colour 1-30; seats 2-9 (the driver included); expiry dates strictly after today; photo (JPEG, PNG) or PDF up to 5 MB.
- **Found on the device:** Expo Go refused `new File(uri).bytes()` on the picker's cache copy ("Missing 'READ' permission"), which showed as "Cannot reach the server". The picker now keeps the original `content://` address (`copyToCacheDirectory: false`), which `new File(uri)` reads. Smoke tests cannot show this; the live test reads real files through a stub of `expo-file-system`.
- Live tests (`live/driver.test.ts`, 7): settings, no profile, application with PNG, PDF and JPEG, approval with `DRIVER_APPROVED` and the role switch, rejection with reasons and apply again, `DOCUMENT_EXPIRED` and `PLATE_ALREADY_REGISTERED`, renewal then vehicle change one at a time.
- Device (Android emulator): the form, the system file picker (PDF and image), the date dialog (earlier days greyed), the send, the pending view, the live approval (the screen changed to "Approved driver" with the vehicle and the 5.00 JOD minimum), and the Wallet pull to refresh (DI-36).
- Not checked on a device: the Arabic form, renewal and vehicle change (Jest only).
- **Home bell fix (owner request after Phase 5):** Home showed two notification bells, because Phase 3 added the bell to the global header (`AppShell`) and the old bell stayed inside `HomeScreen` and `DriverHomeScreen`. The page bells and the unused `iconButton` style are removed; the header bell (with the unread dot) is the only one. Tests C1 and E1b count exactly one bell. Golden changed for `home` and `driver-home` (en, ar). Checked on the device in English and Arabic (the bell sits top right in English, top left in Arabic).

---

## Phase 6. Maps and offering rides

**Goal.** The place picker, current location and map (UC-13; FR11's map), first used to offer, edit and cancel rides (UC-12, FR14, FR24, UC-22, UC-24, FR18).

**Needs.** Phases 4 and 5. Docker for the device check (Part E).

**Steps**

1. **`src/api/geo.ts`:** `GET /geo/search`, `GET /geo/reverse`, `POST /geo/route`.
2. **`PlaceField`:**
   - suggestions in the UI language: debounced, at least 3 characters;
   - choosing one stores `{ label, lng, lat }`;
   - "Use my location": the foreground permission → reverse geocoding.

   Errors: `OUTSIDE_JORDAN`, `GEOCODING_UNAVAILABLE`, permission denied. The place drafts in `useAppState` become these objects, and keep surviving navigation (section M).

3. **`RideMap`** (replaces the drawn `MapPreview`): OSM tiles with the credit (D6), markers for the start, stops and end, the route line, and an optional live marker with a "last updated" time (used in Phase 9). Settings → "Location services" shows the real permission state.
4. **`src/api/rides.ts`:** `POST /rides`, `GET /rides/mine`, `GET /rides/{id}`, `PATCH /rides/{id}`, the cancellation preview, cancel.
5. **Create a ride:**
   - start, end and up to 5 stops (in order, removable);
   - the departure: a date and time picker, 90 minutes to 7 days ahead;
   - seats: 1 to the vehicle's capacity minus 1;
   - the map preview with distance, duration and the estimated fare (the public rate × km, labelled as an estimate).

   Show each refusal translated (minimum balance with a link to the wallet, 4 active rides, overlap, after re-verification, stop detour, vehicle change waiting, no route). Before the form, `canOfferRides` from `GET /wallet` explains when publishing is not possible.

6. **Driver home:** the upcoming rides with status, seats left and pending requests. Each opens **My ride**, a new stack screen `driverRide`: the route, the map, the passengers (Phase 7) and the actions.
7. **Edit:** before any acceptance, everything; after it, only the seats and only upwards (the form says why). **Cancel:** the preview (free, or late with the compensation), then a reason code. `ride:updated` refreshes the screens.

**Screens checked.** Create a ride, Driver home, My ride (section E). Remove "OSRM/Nominatim are not connected", the free-text departure, the sample ride and "Publishing is disabled".

**Tests.**

- Live (fake maps):
  - a place search;
  - the seed driver `+962791000001` creates a ride for tomorrow → listed;
  - a departure 30 minutes ahead → refused;
  - edit the seats;
  - a free cancellation.
- Device (real maps, Docker): suggestions, current location (set with the emulator's location tool), create a ride with one stop, the map draws it.

**As built (Phase 6).**

- New: `src/api/geo.ts`, `src/api/rides.ts`, `src/places/` (`PlaceField`, `location.ts` with the current place and the permission, `usePlannedRoute`), `src/driver/rides.ts` (`useUpcomingRides`, the status texts), `src/components/RideMap.tsx`, `src/screens/driver/RideForm.tsx` (create and edit share it), `DriverRideScreen` (the new `driverRide` stack screen, "My ride"). `MapPreview` and the sample ride are gone; `validateRideOffer` became `validateRidePlan`.
- **Place field:** 3 characters, 400 ms pause, the answer in the app's language; choosing stores `{ address, lng, lat }`; typing again clears the choice; "Use my location" asks the foreground permission, reads the position and its address. Refusals shown in words: no match, search down, permission refused, no position, outside Jordan.
- **Create a ride:** start, up to 5 stops (add, remove, in order), destination, departure (date then time dialog, opening on the first allowed day; 90 minutes to 7 days is checked before sending), seats 1 to the vehicle's seats minus the driver, and the route preview: map, distance, minutes and the estimated fare (public rate × km, labelled an estimate). While the route loads the preview shows the pins and a spinner; if routing fails (`NO_ROUTE`, `ROUTING_UNAVAILABLE`, no network) it shows the pins and the translated error, with no line (added 2026-12-15, branch `fix/road-routes`). Before the form: a wallet under the driver minimum or a vehicle change waiting explains why publishing is blocked (the wallet button opens the Wallet). Every backend refusal has a text. The draft (`rideDraft` in the app state) survives navigation and is emptied by a publish and by logout.
- **Driver home:** the real upcoming rides (status, departure, route, seats free); it reloads on `ride:updated` and `booking:updated`. **My ride** shows the details and the counts, the map, Edit and Cancel. Edit: before any acceptance everything; after it only the seats, upwards (the form says why). Cancel: the cost first (free, or late with 1.00 JOD to each accepted passenger), then a reason. A ride cancelled or changed by someone else reloads on `ride:updated` (the backend does not send it for the driver's own edit; the screen updates from the answer).
- The driver Map tab shows the route of the next ride; the passenger Map tab says "No trip in progress" until the trip phase. Settings → Location services shows Allowed / Blocked / Not asked yet and asks, or opens the phone's settings.
- **Deviation from the roadmap:** the Driver home list does not show the pending-request count, because `GET /rides/mine` has no counts; My ride shows them. **`RideMap` is not pannable by default** (a map inside a scrolling page swallowed the swipe that scrolls the page; found on the device); `interactive` turns it on for the full-screen map of Phase 9.
- **Found on the device (Android emulator, English, the real Docker maps):** (1) **map tiles:** tile.openstreetmap.org answers the app with its "access blocked / tile usage policy" image, because the Android map component cannot send an identifying User-Agent; the route line, the pins and the addresses are fine. Open decision DI-37. The tile address is `EXPO_PUBLIC_MAP_TILES_URL` (default: the OSM server of D6). (2) The date dialog opened on the last allowed day; now on the first (fixed and re-checked). (3) A swipe on the map panned the map instead of the page (fixed: the map is not pannable). (4) "Use my location": the real permission dialogs (coarse, then fine) appear and the row changes to Allowed; the emulator has no GPS fix, so the position step ends in the "position is not available" message (the message was checked; the success path is Jest and the live address tests).
- Device, verified: Settings row and permission, the real Nominatim search in English, both places chosen, the route and the estimated fare (8.9 km · 14 min · 0.36 JOD), start, stop and destination pins, a ride published from the real form and listed on Driver home, My ride of a seed ride with 2 stops and its counts, the Arabic Create form and Driver home (mirrored), the date dialog default. **Not checked on a device:** the Arabic place search, edit, cancel (Jest and live only).
- Tests: smoke section Y (new, 59), the old E4 to E6, E11 and K10 are replaced by it; live `live/rides.test.ts` (6); a fake map and fake location (`__tests__/mockDevice.tsx`). Golden: `home` and `driver-home` changed in the home-bell fix; in Phase 6 `driver-home`, `offer-ride`, `map-driver`, `map-passenger`, `settings`, `logout-dialog` changed and `driver-home-ride`, `driver-ride`, `offer-ride-filled` were added (all in English and Arabic).

---

## Phase 7. Booking: search, request, accept

**Goal.** The whole booking handshake: search (FR07), request (FR08, UC-03), the driver's answer (FR15, UC-14), cancellations and removal (FR10, FR18, UC-04).

**Needs.** Phase 6.

**Steps**

0. **Resync and one loading pattern (Part I-1, I-2), before the booking screens multiply the lists. DONE in Phase 7 (see As built).** A small `useServerData(load, { events })` helper (state, reload, socket events, reload on socket reconnect and on app foreground through `AppState`); `useWallet`, `useLedger`, `useDriverProfile` and `useUpcomingRides` move onto it with their tests unchanged, and the new booking lists use it from the start.
1. **`src/api/bookings.ts`:** search, request, `bookings/mine`, one booking, cancellation preview, cancel, payment method. **`src/api/requests.ts`:** a ride's requests and bookings, accept, reject, remove preview, remove.
2. **Find a ride:**
   - pickup, drop-off and the date (today to 7 days ahead);
   - results: the driver, rating, vehicle type, departure, seats left and the fare range of the segment;
   - with nothing found: `alternativeTimes`, or "No rides found".
3. **Ride details:**
   - the public ride and the driver's public profile (photo, rating, reviews, vehicle);
   - the map;
   - Wallet or Cash;
   - the deposit, from the public settings.

   "Request to join" → `POST /bookings`. Each refusal is translated (deposit balance with a link to the wallet, 3 pending, overlap, own ride, too late, negative wallet).

4. **Booking screen** (the real booking):
   - pending, with the time left;
   - accepted, with the plate and chat open;
   - rejected, expired or cancelled, with the reason.

   It updates on `booking:updated` and the booking notifications. Change the payment method until the fare is paid. **Cancel:** the preview (free, or late with the deposit lost), then confirm.

5. **Home:** the active bookings with their real states. "Message driver" is enabled only when `chatOpen`.
6. **Passenger requests** (driver):
   - per upcoming ride, oldest first: the passenger's name, photo, rating and points, and the time left;
   - accept: `RIDE_FULL` and `REQUEST_EXPIRED` refresh the list;
   - reject: a reason code (`PICKUP_TOO_FAR`, `ROUTE_MISMATCH`, `SCHEDULE_CHANGE`, `OTHER`).

   **My ride → passengers:** remove, with the preview (free within 10 minutes, otherwise compensation) and a reason code. The screen refreshes live on `BOOKING_REQUEST_RECEIVED` and `booking:updated`.

7. **Live helpers (moved from Phase 2):** `onReconnect(handler)` in `src/realtime` (screens reload over REST after a reconnect, because the backend does not restore rooms), used by the booking, request and ride screens. Point the notification types of this phase (`BOOKING_*`, `RIDE_*`, `PASSENGER_REMOVED`, `DEPOSIT_RECEIVED`) to the Booking and My ride screens in `notificationTarget`.

**Screens checked.** Find a ride, Ride details, Booking, Home, Passenger requests, My ride (sections C, E and G). Remove the sample rides, the sample bookings and the sample requests, and the "preview only" booking.

**Tests.**

- Live:
  - the driver creates a ride; a passenger finds it and requests → pending, 1.00 held;
  - a duplicate request → refused;
  - cancel while pending → the hold is released;
  - two passengers request, the driver accepts the first → `BOOKING_ACCEPTED`;
  - the last seat → the second is rejected `RIDE_FULL`;
  - a removal within 10 minutes is free.
- Device: search and request on the emulator; accept made through the API appears live.


**As built (Phase 7).**

- **Step 0:** `useServerData(load, { events, notifications })` in `src/realtime/useSocket.ts`: loads when the screen opens, on the socket events, on notifications of a type pattern, after a reconnect (`onReconnect` in `socket.ts`: the second `connect` of a socket) and when `AppState` becomes active; `reload()` and `setData()` for pull to refresh and answers. `useWallet`, `useLedger`, `useDriverProfile` and `useUpcomingRides` use it; their tests did not change. Smoke Z4 and Z4b test the reconnect and the foreground reload.
- **New:** `src/api/bookings.ts` (search, request, mine, one, cancellation preview, cancel, payment method, the public ride and profile), `src/api/requests.ts` (a ride's requests and bookings, accept, reject, remove), `src/bookings.tsx` (status chip, fare range, rating line, person row, time left), `RideCard` for a search result. `BookingScreen`, `RideDetailScreen`, `RidesScreen`, `HomeScreen` (bookings) and `RequestsScreen` are real; the sample rides, bookings and requests (`fixtures.ts`), `DemoBadge`, `integrationStatus`, `validateSearch` are gone. The state: `rideSearch`, `searchResult`, `selectedRide`, `selectedBookingId`, `paymentMethod` (`wallet` | `cash`).
- **Find a ride:** pick-up and drop-off with `PlaceField`, the day with the date dialog (today to 7 days ahead), `GET /rides/search`. Results show the driver, rating, vehicle type, departure, seats left and the fare range of the passenger's own part (`0.10 – 0.20 JOD`). Nothing that day: the later rides on the route (`alternativeTimes`), or "No rides found".
- **Ride details:** `GET /rides/{id}` and `GET /users/{id}/profile`, the map, up to 3 reviews, the payment choice and the deposit from the public settings. Request to join: each refusal has a text (not available, own ride, too soon, already requested, no match, 3 pending, overlap, balance); a low balance links to the wallet.
- **Booking:** pending (with the time left), accepted (plate, "Message driver"), on board, completed, and rejected, expired or cancelled with the reason. It follows `booking:updated` and the booking notifications. The payment method changes until the fare is paid. Cancel: `GET /bookings/{id}/cancellation-preview` first (free, or "the deposit goes to the driver"), then confirm.
- **Home:** the active bookings with their states; "Message driver" only when `chatOpen`; "Open" shows the booking. (The Cancel button of the sample cards is now inside the booking.)
- **Passenger requests (driver):** the upcoming rides that have pending requests, oldest first: name, photo, rating, pick-up and drop-off, fare, time left. Accept; Reject with a reason code. `RIDE_FULL`, `REQUEST_EXPIRED`, `NOT_PENDING` refresh the list.
- **My ride → Passengers:** accepted and on-board passengers, Message, and Remove for an accepted one before the start: the cost is shown first (free within 10 minutes of the acceptance, otherwise 1.00 JOD compensation) with a reason code. **The backend has no remove preview, so the cost is worked out from `acceptedAt`; the answer of the server (`late`, `compensation`) decides.** My ride reloads on `BOOKING_REQUEST_RECEIVED` and `booking:updated`.
- **Notifications:** `notificationTarget(type, params)` returns the screen and the booking or ride (the backend sends the ids as **numbers**, found by the live test). A passenger's BOOKING_*, RIDE_UPDATED, RIDE_CANCELLED, RIDE_EXPIRED, PASSENGER_REMOVED open the booking; BOOKING_REQUEST_RECEIVED opens Passenger requests; a cancellation by the passenger or the system opens My ride. DEPOSIT_RECEIVED has no ride id, so it opens Home.
- **Deviations / not done:** "Pending requests" are not on the Driver home cards (the list has no counts). The Booking title is "Booking" (it was "Booking preview"). Home's sample "Cancel" became "Open".
- **Device (Android emulator, the real maps, English):** Home with the real bookings (On board with the chat closed, Booked with Message driver); the Rides search with two real Nominatim places and a day from the dialog (13 to 20 Dec allowed); the result with the fare range; Ride details with reviews and the map; Request to join; the pending booking with "12 h 0 min"; the driver accepted through the API and the open Booking screen turned to "Booked" with the plate and the chat button by itself, and Ride details' seats went from 3 to 2. A real search of 1.2 km off the ride found nothing (the 1 km match radius, correct). **Not checked on a device:** cancel, the payment change, Arabic, the driver's screens (Jest and live only).

---

## Phase 8. Chat

**Goal.** One live chat per accepted booking (FR23, FR11).

**Needs.** Phase 7.

**Steps**

1. **`src/api/chat.ts`:** `GET` and `POST /bookings/{id}/messages`.
2. **Conversations** (built from existing calls; the backend has no list endpoint):
   - passenger: the active bookings with `chatOpen`;
   - driver: the accepted bookings of the upcoming and in-progress rides.

   The driver's Messages tab opens the list. "Message driver" and My ride's "Message" open one conversation.

3. **Conversation:**
   - the history, paged by `after`;
   - live `chat:message`;
   - send: 1–1000 characters, counted the way the backend counts them (`MESSAGE_TOO_LONG`).

   When the chat is closed (after boarding), the history stays readable and the composer becomes "Chat closed". `CHAT_MESSAGE` opens the conversation.

**Screens checked.** Messages (section F). Remove the single sample conversation and the "local messages" counter.

**Tests.**

- Live: the passenger and the driver exchange messages and each receives the other's `chat:message`; a stranger gets 404; after on board → `CHAT_CLOSED`.
- Device: a message sent through the API appears live.


**As built (Phase 8).**

- **New:** `src/api/chat.ts` (`loadChat` reads the history page by page with `after`, 100 at a time; `sendMessage`), `ConversationScreen` (the new `conversation` stack screen), `ChatScreen` is now the Messages list. The state: `chatDrafts` (one draft per booking) and `chatBookingId`; `chatMessages`, `messageCount` and the sample conversation are gone.
- **The list:** the driver's accepted bookings on the upcoming and in-progress rides; for a passenger (reached from a notification) the active bookings with `chatOpen`. The driver's Messages tab opens it; a row opens the conversation and Back returns to the list.
- **The conversation:** the other person on top (from `GET /bookings/{id}`), the history, live `chat:message` (shown once; the sender's own echo is not repeated; another booking's message is ignored), reload after a reconnect and on return to the app, the composer with the counter. A message is 1 to 1000 **characters** (an emoji is one; the backend counts the same way); a whitespace message is ignored; `MESSAGE_TOO_LONG` and `CHAT_CLOSED` have texts; once the chat is closed (the passenger boarded, the booking ended) the history stays and the composer is replaced by "Chat closed".
- **Ways in:** Home's and the Booking's "Message driver", My ride's "Message", the Messages tab (driver) and a `CHAT_MESSAGE` notification.
- **Device (emulator):** the passenger opened the conversation from the accepted booking, sent a message, and the driver's reply sent through the API appeared live. **Not checked on a device:** Arabic, the driver's Messages list, "Chat closed".

---

## Phase 9. The trip

**Goal.** The driver runs the trip and both sides see it live: start, GPS every 5 seconds, each passenger's progress, end (FR16, UC-26, NFR02); the passenger's live map (FR11).

**Needs.** Phase 7.

**Steps**

1. **Background location first.** Request foreground and background permission (`expo-location`, a task through `expo-task-manager`), and prove on the emulator in Expo Go whether background fixes arrive.
   - If they do not, ask the owner to approve a local development build (Part E). That build then replaces Expo Go for this and later device checks.
   - Do the other steps meanwhile (rule 7).
2. **`src/api/trips.ts`:** start, arrived, on board, no-show, drop-off, end, location.
3. **Start:** allowed 15 minutes before to 30 minutes after departure, with at least one accepted passenger (the button says when it is not allowed yet) → `POST /rides/{id}/start { backgroundLocationGranted: true }`, sent only after the permission is really granted.
4. **GPS:**
   - every 5 seconds while in progress: `location:update` with `accuracy`;
   - show the acknowledged km;
   - ignore `THROTTLED`, `LOW_ACCURACY` and `IMPLAUSIBLE_JUMP` quietly;
   - stop at the end or on cancel;
   - after a reconnect, join the ride room again (`joinRide` / `leaveRide` in `src/realtime`, using the acknowledgements; moved from Phase 2).
5. **Driver's active ride** (the driver's Map tab): the map, and for each passenger in pickup order:
   - **Arrived:** `TOO_FAR_FROM_PICKUP` shows the distance;
   - **On board**;
   - **No-show:** enabled 10 minutes after Arrived;
   - **Dropped off:** shows the fare;
   - **End ride:** a confirmation listing who never boarded.

   `DEPARTURE_SOON` and `END_RIDE_PROMPT` open it.

6. **Passenger's map** (accepted or on board):
   - join the ride room;
   - live `ride:location`;
   - when the screen opens, `GET /rides/{id}/location` (`NO_LOCATION_YET` → "Waiting for the driver");
   - without an update for more than 15 seconds: the last position with "Last updated hh:mm:ss" (FR11);
   - the state comes from `booking:updated` (started, arrived, on board, dropped off).

**Screens checked.** Both Map screens, My ride, Booking. Remove "GPS unavailable", "Map service not connected", the sample passenger, "Preview finish" and "Tracking: Unavailable".

**Tests.**

- Live:
  - `clock.set` into the start window;
  - start; the driver sends fixes along the fake route; the passenger's socket receives `ride:location`;
  - arrived within 150 m → on board → drop-off (fare) → end (commission charged, ride completed).
- Device: `live/tools/shift-ride.js` brings a ride into the window; the emulator replays a GPS route; the km increases; a second emulator session (or the API) watches as the passenger.


**As built (Phase 9).**

- **Map tiles (DI-37 closed):** the owner chose a backend tile proxy. Backend phase B30 (F53): `GET /api/v1/geo/tiles/{z}/{x}/{y}.png`, public, rate-limited, OSM tiles fetched with an identifying User-Agent, 7-day disk cache, at most 2 downloads at a time. `RideMap` uses `<server>/api/v1/geo/tiles/{z}/{x}/{y}.png` by default (`EXPO_PUBLIC_MAP_TILES_URL` still overrides it).
- **New:** `src/api/trips.ts` (start, last location, arrived, on board, no-show, drop-off, end), `src/driver/tracker.ts` (the GPS), `StartRide` on My ride, `ActiveRide` (the driver's Map tab while a ride is in progress), `TripMap` (the passenger's Map tab); `socket.ts` has `joinRide` / `leaveRide` (re-joined after a reconnect) and `sendLocation` (with the acknowledgement); `useServerData` takes a `key` to load again when what it reads changes; `live/tools/shift-ride.cjs` moves a test ride into the start window for device checks.
- **Background location (step 1), decided without the owner on his instruction:** the GPS uses a background location task (`expo-task-manager`, installed) when the build can run it, and otherwise a foreground watch every 5 seconds while the app is open. Expo Go on Android cannot run the background task, so in Expo Go the driver keeps EcoRide open during a trip (the active ride says so); a development build (DI-34, as for push) lifts it. The start still requires "allow all the time" (the backend's `backgroundLocationGranted`); without it the screen explains and offers the phone settings.
- **Start:** on My ride, enabled from 15 minutes before to 30 minutes after the departure with an accepted passenger; otherwise it says why. It starts the ride, the GPS and opens the active ride.
- **Active ride:** the map with the driver's position, the distance driven (the `km` of each acknowledgement; THROTTLED, LOW_ACCURACY and IMPLAUSIBLE_JUMP are ignored quietly), each passenger in pick-up order (straight-line distance from the start): Arrived (sends the last fix; `TOO_FAR_FROM_PICKUP` shows the metres), On board, No-show (enabled 10 minutes after the arrival, with the minutes left), Dropped off (the fare and whether the wallet paid it). End ride asks first and names who never boarded; the GPS stops. A ride in progress after a restart starts the GPS again (not an ended one).
- **Passenger's map:** the booking on board, else the accepted one whose ride is under way, else the next accepted one ("has not started", with the time). It joins the ride room, reads `GET /rides/{id}/location` (`NO_LOCATION_YET`: "Waiting for the driver"), follows `ride:location`, and after 15 seconds without a fix shows "Last updated hh:mm:ss" (FR11). The state follows `booking:updated` (on the way, arrived, on board).
- **Notifications:** DEPARTURE_SOON, DEPARTURE_NOW, END_RIDE_PROMPT, RIDE_STARTED and DRIVER_ARRIVED open the Map tab.
- **Tests:** smoke section TR (24), live `live/trip.test.ts` (start window and permission refused; fixes reach the passenger's room; THROTTLED; arrived too far then within 150 m; on board; drop-off fare paid; end with the commission). Device checks: in the Phase 12 pass (the emulator gives no GPS fix in Expo Go, see the Phase 6 notes).

---

## Phase 10. After the trip: pay, rate, history

**Goal.** Pay later, cash confirmation and dispute (FR09, FR17, UC-05), ratings (FR12, FR19, UC-09), history (UC-10).

**Needs.** Phase 9.

**Steps**

1. **`src/api/payments.ts`:** pay, cash confirm, report unpaid, rate, pending ratings.
2. **Passenger:**
   - the final fare;
   - wallet: paid, or "Pay now" (`INSUFFICIENT_BALANCE` links to the wallet);
   - cash: "I paid in cash".
3. **Driver:** "Confirm cash received". "Report not paid" appears only after the passenger confirmed, and explains the 3-day review.
4. **Ratings:** after payment (`RATE_TRIP`, and `GET /ratings/pending` as a Home prompt): 1–5 stars and an optional review (up to 500 characters); once only.
5. **History:**
   - passenger: `GET /bookings/mine?status=past` (the outcome, fare, payment, both ratings);
   - driver: `GET /rides/mine?status=past` (completed bookings, fare total);
   - paged, with "No ride history available";
   - statuses translated (closes DI-07 for the history).

   The payment notifications open the right booking.

**Screens checked.** Booking (after drop-off), My ride (after end), History, the rating sheet. Remove the sample history.

**Tests.**

- Live:
  - after a trip: a wallet fare paid at drop-off;
  - cash confirmed by both → paid;
  - a second cash trip with an unpaid report → disputed;
  - both rate;
  - history lists everything;
  - `clock.advance` 24 hours plus `runJob('defaultUnpaid')` → `BOOKING_DEFAULTED` shown.
- Device: rate a trip and open the history.


**As built (Phase 10).**

- **New:** `src/api/payments.ts` (pay, cash confirm, report unpaid, rate, pending ratings), `src/payments.tsx` (`RateTrip`, `PassengerPayment`, `DriverPayment`, `PendingRatings`), the history calls `bookingHistory` and `rideHistory` (paged). `src/fixtures.ts` is gone: no sample data is left.
- **Passenger (Booking):** a completed unpaid wallet fare shows "Payment due" with Pay now (`INSUFFICIENT_BALANCE` links to the wallet); a cash fare shows "I paid in cash". A paid trip not rated yet shows the rating (1 to 5 stars, required; a review of up to 500 characters counted as characters, optional; sent once); a rated one says how it was rated. Home's "active" list also keeps an unpaid completed booking.
- **Driver (My ride → Passengers):** completed passengers with their fare; a cash fare not paid shows "Confirm cash received" and "Report not paid" with the 3-day review explained. **Deviation:** the roadmap shows the report only after the passenger confirmed, but the booking has no field for that, so both buttons show and the server's `PASSENGER_NOT_CONFIRMED` explains a report that came too early. A paid passenger not rated yet can be rated.
- **Ratings prompt:** `GET /ratings/pending` on both home screens ("Rate your trips"), reloaded on RATE_TRIP and FARE_PAID.
- **History (UC-10):** the passenger's ended bookings (outcome with the reason, fare, payment status, both ratings) or the driver's ended rides (status, reason, completed trips and the fare total, distance), 20 a page with "Show more", "No ride history available" when empty; statuses translated (DI-07 for the history).
- **Notifications:** TOP_UP_TO_PAY, CASH_DUE, FARE_PAID, RATE_TRIP, PAYMENT_DISPUTED, BOOKING_DEFAULTED, FARE_REFUNDED, NO_SHOW_REVERSED, MARKED_NO_SHOW, DROPPED_OFF open the booking (passenger) or My ride (driver); CASH_CONFIRM_REQUEST opens My ride. `notificationTarget` takes the role.
- **Tests:** smoke section PY (24); live `live/payments.test.ts` (wallet paid at drop-off, both rate once, histories; cash confirmed by both; cash reported, disputed; unpaid cash defaults after 24 hours with `runJob('defaultUnpaid')`).

---

## Phase 11. Safety and support

> **Changed on 2026-12-17 (owner decision): the SOS was removed from the app** (the button, the 911 dialler shortcut, the offline resend `src/safety/sos.ts`, `sendSos`, their tests and the SF1-SF4 smoke tests). Everything below that says SOS is the history of this phase. The backend's `POST /support/sos` and its admin handling were left in place and are not used by the app.

**Goal.** SOS (FR26, UC-25), trip sharing (FR26), support requests and the ticket list (UC-08), the no-show dispute (FR22).

**Needs.** Phase 9 (Phase 10 is not required).

**Steps**

1. **SOS:**
   - a red button on the passenger's booking and map screens (accepted or on board) and on the driver's active ride;
   - confirmation → the dialler with 911;
   - `POST /support/sos` with the `bookingId` (passenger) or the `rideId` (driver), and the last position if known;
   - without a connection, the request is kept and sent when the connection returns (UC-25 4b).
2. **Share trip:** the system share sheet with the driver's name, the vehicle (model, colour, plate), the route and the estimated arrival.
3. **`src/api/support.ts`:** create, my tickets, one ticket.
4. **New request:**
   - the backend's 5 categories (D4);
   - a booking or ride when needed (required for cash and no-show disputes);
   - the description: 1–5000 characters (D5);
   - optional evidence: JPEG, PNG or PDF.

   The ticket id is the reference shown to the user. `MARKED_NO_SHOW` opens the booking with "Dispute" (until `disputeUntil`), which opens this form filled in.

5. **My requests:** the list, and the detail with the resolution. The screen refreshes on `TICKET_UPDATED` and `TICKET_RESOLVED`.

**Screens checked.** Help and support, the ticket detail (new), Booking and the map screens (SOS, share). Remove the "Safety" category and "will not create a ticket".

**Tests.**

- Live:
  - SOS by a passenger → a high-priority ticket; a second press → the same ticket;
  - SOS with no live booking → refused;
  - a ticket with a PDF → `TICKET_RECEIVED`; `support` resolves it → `TICKET_RESOLVED`;
  - a cash dispute without a booking → 422.
- Device: SOS opens the dialler (do not call); send a ticket with an image.

**As built (Phase 11).**

- **New:** `src/api/support.ts` (create a ticket, JSON or multipart with evidence; my tickets; one ticket; SOS), `src/safety/sos.ts` (`raiseSos`: sent, or kept and sent again on reconnect and every 15 s; dropped at sign-out), `src/safety/SafetyBar.tsx` (`SosButton`, `ShareTrip`), `src/screens/shared/TicketScreen.tsx` (screen `ticket`, "Support request"). `Button` has a `danger` style (red) for the SOS.
- **SOS:** on Booking and the passenger's trip map (accepted or on board) and on the driver's active ride. It asks first, opens the dialler with 911 (`tel:911`, nothing is called by the app), then sends `POST /support/sos` with the booking or the ride and the last fix the app has. Offline it says the alert will be sent when the connection is back (UC-25 4b). A second press reaches the same ticket (the server's rule).
- **Share trip:** `Share.share` with the driver, the vehicle (model, colour, plate), the route and the expected arrival.
- **Help and support:** the 5 backend categories (D4; "Safety" and "will not create a ticket" are gone); a booking chooser, required for cash and no-show disputes (`BOOKING_REQUIRED` otherwise); the description 1–5000 characters (D5); optional evidence (JPEG, PNG or PDF, the document picker); "Request #id received". "My requests" lists the tickets; a ticket opens with its status and the resolution, and reloads on TICKET_* notifications. Booking has "Get help with this booking"; a no-show booking has "Dispute the no-show" (the form filled in); the driver's ride has "Report a problem with this ride". **Deviation:** the booking has no `disputeUntil` field, so the button shows on every no-show booking and the server's `NO_SHOW_DISPUTE_WINDOW_CLOSED` explains a late one.
- **Tests:** smoke section SF (18); live `live/support.test.ts` (SOS high priority, the same ticket twice, refused without a live booking; a ticket with a PDF gives TICKET_RECEIVED, Support resolves it, TICKET_RESOLVED; a cash dispute without a booking is BOOKING_REQUIRED). Device: in the Phase 12 pass.

---

## Phase 12. Final pass

**Goal.** Prove the whole app on real devices, leave no demo code, and close the docs.

**Needs.** Phases 1–11 (Phase 13 if it was done).

**Steps**

1. **Remove what is left of the demo:** `src/fixtures.ts`, `demoOnly`, `DemoBadge`, `previewAction`'s demo texts. A smoke test searches the source for "sample", "preview only" and "not connected".
2. **Check that every backend error code the app can receive has a translation** (a smoke test compares with `backend/src/lib/errorCodes.js`).
3. **A live "journeys" file** that chains the earlier phases' live tests into the main flows: passenger onboarding, driver onboarding, wallet trip, cash dispute, cancellations, no-show dispute, default recovery, SOS, account deletion.
4. **Device pass:**
   - on the Android emulator (the agent), in English and Arabic;
   - on the iPhone (the owner, asked now per Part E);
   - the checklist is `docs/INTEGRATION_DEVICE_PASS.md`: the still-valid rows of `DEVICE_CHECKS.md` (RTL, keyboard, Back, accessibility, startup, measurements) plus one row per real flow.

   Each failure becomes a fix with a test.

5. **Contract and CI (Part I-3, I-5):** `npm run api:sync` leaves no diff (the generated types equal the backend's `openapi.yaml`); a GitHub Actions workflow runs typecheck, lint, smoke and perf on every push (the live tests stay local: they need MySQL).
6. `npm run perf`: the budgets still pass; record the numbers in `docs/REFACTORING_HISTORY.md`.
7. **Docs:**
   - `README.md` (running against the backend);
   - `docs/ARCHITECTURE.md`;
   - `docs/REFACTORING_HISTORY.md` (token storage; HTTPS needed in production);
   - `CLAUDE.md` (the "frontend-only demo" text replaced);
   - `docs/DEFERRED_ISSUES.md` (every item closed or re-targeted);
   - this file, marked complete.

   The outside work that remains: B27, deployment and HTTPS, iPhone push, the admin dashboard.

**Tests.** The full definition of done, the journeys file, and both device passes with nothing failing.

**As built (Phase 12).**

- **Demo removed:** `src/services/ecoRideApi.ts` (`demoOnly`) and `previewAction` are gone (`src/fixtures.ts` went in Phase 10). Smoke test S13 fails on "sample", "preview only", "not connected", `demoOnly` or `previewAction` in `src`.
- **Error codes:** smoke test S12 compares `src/api/errors.ts` with the backend's `errorCodes.js`: every code has English and Arabic text except the 17 that only the admin dashboard receives (listed in the test, which also fails if one of them starts being translated or disappears). 11 texts were added (BAD_JSON, FORBIDDEN, ACCOUNT_DEACTIVATED, FILE_MISSING, ROUTE_NOT_FOUND, RIDE_NOT_EDITABLE, SEATS_BELOW_ACCEPTED, SEATS_CAN_ONLY_INCREASE, CONFLICT, INVALID_STATE, IMMUTABLE).
- **Journeys:** `live/journeys.test.ts` (7): passenger onboarding with a top-up; driver onboarding and a wallet trip with an SOS on the way, paid and rated; a cash dispute with its ticket; cancellations by both sides; a no-show marked, disputed and reversed by Support; a defaulted fare recovered by the next top-up; account deletion. Every step goes through `src/api`; only the admin decisions and the clock are played by the test; each journey ends with the database's consistency checks.
- **Contract and CI:** `npm run api:check` (`scripts/api-sync.cjs --check`) fails if the generated files are behind the backend. `.github/workflows/ci.yml` runs typecheck, lint, smoke and perf on every push and pull request (the live tests and the checks against the backend need its checkout and MySQL: local only).
- **Perf:** the 16 budget and measurement tests pass; the numbers are in REFACTORING_HISTORY ("Performance after the integration"). Home and Wallet mount above gate c (3x the median): explained there, not changed.
- **Device pass:** DEVICE_CHECKS, "Integration final pass": on the emulator in English and Arabic (the map tiles through the proxy, SOS and the dialler, a support request with an image, its resolution live, the role colours); the trip with a GPS fix, Share trip and pull to refresh are left for a phone, with the iPhone rows (the owner).
- **Docs:** README (running against the backend, the tile proxy, development builds, HTTPS in production), ARCHITECTURE, REFACTORING_HISTORY (data handling and permissions after the integration), CLAUDE.md, DEFERRED_ISSUES (DI-07, DI-27, DI-32, DI-37 closed; DI-20, DI-34, DI-36 re-targeted).
- **Outside work that remains:** B27 (WhatsApp OTP, the owner's Meta account), deployment with HTTPS, push (Phase 13: the owner's Firebase file; no iPhone push, D8), the admin dashboard (a separate project), the iPhone and physical-Android device rows.

---

## Phase 13 (optional). Push notifications

> **Cancelled (owner, 2026-12-19, backend decision F59).** The delivered app has no push notifications; it shows them in the app while it is open. The steps below are kept only as a record, in case push is wanted later.

**Goal.** Real FCM pushes on Android with tap-to-open (UC-11, M8). Can run any time after Phase 2. If the owner's Firebase step is not ready, skip it: Phase 12 lists push as remaining outside work.

**Needs.** Phase 2. The owner's `google-services.json` (asked at the start of this phase, Part E). If Phase 9 already made a development build, reuse it.

**Steps**

1. `app.json`: the `expo-notifications` plugin and `android.googleServicesFile`; `google-services.json` is added to `.gitignore`. Build the development client (`npx expo run:android`) and install it on the emulator (a Google Play image).
2. After sign-in: notification permission → `getDevicePushTokenAsync()` (the native FCM token, not an Expo token) → `PUT /me/device-token`; send it again on refresh. On sign-out: `DELETE /me/device-token`.
3. A push received while the app is open is not shown twice. Tapping a push opens the screen named by the catalogue (Phase 2).
4. `README.md`: Expo Go still works for everything except push; how to build and run the development client.

**Tests.**

- Smoke: the token calls; tapping a payload opens the right screen.
- Device: on the development build, a top-up rejected through the admin API arrives as a push within 5 seconds while the app is in the background, and tapping it opens the Wallet.
