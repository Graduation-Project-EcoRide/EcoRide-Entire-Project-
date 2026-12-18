# EcoRide admin website: roadmap

The plan for the admin web dashboard (FR04, UC-ER-14 to UC-ER-20, the "Admin Web Dashboard" scope item of `EcoRide x4.docx`). It is written for the coding agent that builds it, one phase at a time, and for the owner who approves each phase.

The backend for it is already built and tested (backend phases B3, B8 to B13, B22 to B26): about 50 admin endpoints, four strict roles, the audit log, the admin socket events and the reports. **This website is a client of that API.** Almost all of the work is the screens, their states and their tests. The backend changes it needs are few, and they are listed in Part D.

## Progress

| Phase | What | Status |
|---|---|---|
| A1 | Project foundation | **done 2026-12-17, approved by the owner 2026-12-19** |
| A2 | Sign-in, session and roles | **done 2026-12-18, approved by the owner 2026-12-19** |
| A3 | The live layer and the home page | **done 2026-12-18, approved by the owner 2026-12-19** |
| A4 | Verification | **done 2026-12-18, approved by the owner 2026-12-19** |
| A5 | Finance | **done 2026-12-18, approved by the owner 2026-12-19** |
| A6 | Support and moderation | **done 2026-12-18, approved by the owner 2026-12-19** |
| A7 | Super Admin (admins, settings, broadcasts, audit log) and the live settings on the phone | **done 2026-12-18, approved by the owner 2026-12-19** |
| A8 | Reports | **done 2026-12-18, approved by the owner 2026-12-19** |
| A9 | The admin and the phone together (cross-app checks) | **done 2026-12-18, approved by the owner 2026-12-19** |
| A10 | Hardening, accessibility and deployment | **done 2026-12-18, approved by the owner 2026-12-19** |

Update this table at the end of each phase.

---

## Part A. Rules for this work

These rules exist so that every phase gives accurate, high-quality results. Read them before each phase.

### A-1. How a phase is run

1. **One phase at a time.** Read the phase, do only its steps, run its checks, then report and **stop**. Ask the owner before starting the next phase. Never start the next phase on your own (the project's phase workflow in `CLAUDE.md`).
2. **Read before you write.** Before building a screen, read its endpoints in `code/backend/docs/openapi.yaml` and the controller and service behind them in `code/backend/src`. The backend is the source of truth for every rule, field, error code and role. Never guess a field name or a rule from memory.
3. **Anything not in the phase needs the owner's yes:** a new library beyond Part C, a backend change, a change to a decision in Part B or in `documentation/backend-fixes.md`. Put it in the report under **"Outside the plan"** with the reason, and wait.
4. **The report at the end of a phase:** what was built (files), the checks and their results (with the numbers), the screens checked in the browser, what was not done and why, the decisions taken (each with its reason), and "Outside the plan". Write it so the owner can approve it without reading the code.
5. **No commits without the owner's yes.** Never print or commit `.env`, tokens or passwords. The seed admin password (`Test@1234`) is test data for `ecoride_test` only.
6. **Only the test database.** Every manual check and every test uses `ecoride_test`: `DB_NAME=ecoride_test SCHEDULER_ENABLED=false npm run dev` in `code/backend`. Never point the website at the real `ecoride` database during development.

### A-2. Correctness

1. **Types come from the backend, never by hand.** `npm run api:sync` generates `src/api/generated/schema.d.ts` from `../backend/docs/openapi.yaml` (as the mobile app does), and `npm run api:check` fails when it is behind. Every request goes through the typed client, so a wrong path, field or body is a compile error.
2. **The server decides.** The backend enforces every role (F40, F23) and every rule (amounts, reasons, state changes). The website hides what a role cannot use, but it never relies on that for security, and it always shows the server's refusal (`{ error: { code, message, details } }`) in plain words. Every error code the admin endpoints can return has a text in one table (`src/api/errors.ts`), with a test that fails when the backend adds a code without a text (the mobile app's S12 test is the model).
3. **Money is a string.** The backend sends money as strings with 2 decimals (`"0.10"`) and rates with 3 (`"0.025"`). Show them as they are with "JOD". Never parse money into floats or do arithmetic on it in the browser. Amounts typed by an admin are sent as strings and validated by the server.
4. **Time is Jordan time.** The backend sends UTC ISO times. Show every date and time in `Asia/Amman` with `Intl.DateTimeFormat`, never in the browser's own zone. Report ranges are Jordan calendar dates (`YYYY-MM-DD`), as the reports endpoints expect.
5. **One source of server state.** Server data lives in TanStack Query only, never copied into component state or a global store. Each feature defines its query keys in one place (`queryKeys.ts`). A mutation invalidates exactly the keys it changes.
6. **Every screen has four states:** loading, empty, error (with Retry) and data. A list says what it shows and how many. Nothing is left blank or shows `undefined`.
7. **Reason codes come from the backend.** Where an endpoint takes a `reasonCode` (an enum in `src/config/reasonCodes.js`), offer exactly that list with readable labels, never a free-text substitute.
8. **Every admin action that changes something is explicit.** Approve, reject, suspend, ban, reverse, refund, force-cancel, deactivate, change a setting and broadcast each use a confirmation dialog that names what will change and for whom. A reason field is required when the backend requires one, and the button stays enabled but, pressed with the reason empty or too short, shows "A reason is required." (owner decision D2, 2026-12-19). The button shows progress and cannot be pressed twice. After success: a toast, the queue updates, and the audit log has the row (the backend writes it).
9. **Files are fetched with the token, never through the URL.** CliQ proofs, driver documents and ticket evidence are protected endpoints. Fetch them with the `Authorization` header, show them from an object URL (image or PDF), and revoke the URL when the viewer closes. Never put a token in a query string or log it. Each role sees only its own files (F23): Finance the CliQ proofs, Verification the driver documents, Support the ticket evidence.

### A-3. Quality

1. **TypeScript strict** (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`), ESLint with no warnings, no `any`, no `console` in `src`.
2. **Feature folders:** `src/features/<feature>/` holds that feature's pages, components, hooks and query keys. Shared building blocks go in `src/components/`. A file stays small and does one thing.
3. **Accessible by default (WCAG 2.2 AA):** every control has a visible label, everything works with the keyboard, focus is visible and returns to the right place when a dialog closes, colour is never the only signal (a status has text too), and text contrast is at least 4.5:1. Tables use real table markup with headers. Icon-only buttons have an `aria-label`. An automated axe check runs in the component tests.
4. **Consistent look:** one theme in `src/theme.ts` with the EcoRide colours (teal `#004F45` and green `#006E21` from the mobile app). No colour literals outside the theme. The layout works from 1024 px wide upwards; phones are not a target.
5. **Tests with every phase.** Component tests (Vitest, Testing Library, MSW for the API) cover each screen's four states, the role guard and every action, including the refusal texts. End-to-end tests (Playwright) drive the real website against the real backend on `ecoride_test` for the phase's main flows. Tests use what the user sees (roles, labels and text), never component internals.
6. **The definition of done for every phase:** `npm run typecheck`, `npm run lint`, `npm test` and `npm run test:e2e` all pass. `npm run api:check` passes. The phase's screens were opened in a real browser with the seed admins, at 1280 px and 1024 px wide. The README and this roadmap's progress table are updated.

### A-4. Security

1. **The admin token:** kept in memory and in `sessionStorage`. It survives a page refresh, it is gone when the tab closes, it is never in `localStorage`, a cookie the website sets, or a URL. When it expires (8 hours, F20) or the server answers 401, the website clears it, closes the socket and returns to the sign-in page with a message. "Log out everywhere" (F39) is in the account menu.
2. **XSS defence**, because a stolen admin token is the biggest risk: no `dangerouslySetInnerHTML`, no third-party scripts or fonts from other sites, and in production a strict Content Security Policy (`default-src 'self'`, `connect-src` to the API and its socket origin only, `img-src 'self' blob: data:`, `frame-ancestors 'none'`). User-written text (ticket descriptions, names, reviews) is always shown as text.
3. **No secrets in the bundle.** Only `VITE_API_BASE_URL` is configured, and it is not secret. Never add a key to a `VITE_` variable.
4. **The sign-in page** shows the server's lockout and rate-limit answers (429 `RATE_LIMITED`, F21) as they are, and never says whether the username or the password was wrong.

---

## Part B. Decisions (taken; change only with the owner's yes)

| # | Question | Decision | Why |
|---|---|---|---|
| AD1 | Where the code lives | `code/admin`, a separate Vite app inside the project (beside `code/backend` and `code/frontend`). It uses `../backend/docs/openapi.yaml` for its types. | The scripts expect that layout, as the mobile app's do. One repository (EcoRide-Entire-Project) holds everything. |
| AD2 | Stack | React 19 + TypeScript + Vite (the document names React and Vite), React Router for pages, TanStack Query v5 for server state, `openapi-fetch` + `openapi-typescript` for the typed client, Mantine (components, forms, dates, notifications, charts) for the UI, React Hook Form + Zod for forms, `socket.io-client` for the live events. Tests: Vitest, Testing Library, MSW, axe, Playwright. | Mature and well documented, accessible components, and one typed contract with the backend. Mantine gives tables, dialogs, date pickers and charts without building them. |
| AD3 | Versions | The latest stable release of each library at install time (check with `npm view <pkg> version`), pinned with `--save-exact`, as the backend does (F18). | Reproducible builds. |
| AD4 | Language | English only, but every visible text goes through one messages file (`src/i18n/en.ts`), so that Arabic can be added later without touching the screens. | The document requires Arabic for the mobile app, not for the internal dashboard. Keeping the texts in one place keeps the door open. |
| AD5 | Token storage | Memory + `sessionStorage`, with the CSP and the other A-4 defences. An HttpOnly-cookie sign-in (a backend change) is a possible later hardening step, not part of this plan. | The backend uses bearer tokens for admins, and the socket uses the same token. Cookies would need CSRF protection and a backend change. The 8-hour expiry and server-side revocation (`token_version`) limit the damage of a leaked token. |
| AD6 | SOS | No SOS screen. The SOS button was removed from the mobile app (2026-12-17), so no new SOS alerts arrive. The backend removed SOS completely on 2026-12-18 (F57), so there is no `openSos` count and no `admin:sos` event any more. | Nothing in the app can raise one any more. |
| AD7 | Real-time model | Socket events never carry the data a screen shows: they **invalidate** TanStack Query keys, and the screen fetches the fresh state. After a reconnect, everything shown is fetched again (events missed while disconnected are not replayed). | Simple and always correct; the backend's own rule is "load the latest state". |
| AD8 | Roles in the website | Each role sees only its modules (FR04, F40): Super Admin: Admins, Settings, Broadcasts, Audit log, Reports. Support: Tickets, Users, Rides, Reports. Finance: Top-ups, Withdrawals, Transactions, Reports (Revenue included). Verification: Driver queue, Reports. Revenue is shown to Finance and Super Admin only. | The backend's role guards, mirrored in the menu and the page guards. |

---

## Part C. The connection between the website and the mobile app

The website and the mobile app never talk to each other directly. They meet in the backend: the website calls the admin API, the backend changes the data in one transaction with its audit row, and then it tells the user's phone with a **notification** (a Socket.io `notification` event when the app is open, and an FCM push), plus `booking:updated` or `ride:updated` where a booking or ride changed. The app reloads the affected screen when that event arrives.

So, to make sure every admin action shows on the mobile app, each one is listed here with what the phone receives and where it appears. Phase A9 verifies every row on a real stack.

| Admin action (website) | Endpoint | What the phone receives | Where it shows in the app |
|---|---|---|---|
| Approve or reject a driver application | `POST /admin/verification/items/{driverId}/approve` or `reject` | `DRIVER_APPROVED` or `DRIVER_REJECTED` (with the reason) | The notification opens Become a driver; the status shows approved (Switch role works) or rejected with the reason |
| Approve or reject renewed documents or a vehicle change | the same endpoints (the item's kind) | `RENEWAL_*`, `VEHICLE_CHANGE_*` | The driver profile status |
| Approve or reject a top-up | `POST /admin/finance/topups/{id}/approve` or `reject` | `TOPUP_APPROVED` (amount) or `TOPUP_REJECTED` (reason); approval also pays unpaid wallet fares (`FARE_PAID`, `DEBT_RECOVERED`) | Wallet balance and history; the booking's payment status |
| Complete, reject or fail a withdrawal | `POST /admin/finance/withdrawals/{id}/complete`, `reject` or `transfer-failed` | `WITHDRAWAL_COMPLETED` or `WITHDRAWAL_REJECTED` | Wallet |
| Reverse a ledger entry | `POST /admin/finance/transactions/{id}/reverse` | the wallet changes (the balance is read again when the app opens the wallet) | Wallet history shows the reversal row |
| Suspend, ban or reinstate a user | `POST /admin/users/{id}/suspend`, `ban` or `reinstate` | `ACCOUNT_SUSPENDED` or `ACCOUNT_BANNED`; the sessions end at once (F49), so the app signs out with a message. Their passengers get `RIDE_CANCELLED_DRIVER_SUSPENDED` or drivers `BOOKING_CANCELLED_BY_SYSTEM`. `ACCOUNT_REINSTATED` | The sign-in screen with the reason; the other users' bookings and rides |
| Force-cancel a ride | `POST /admin/rides/{id}/force-cancel` | `RIDE_CANCELLED_BY_SUPPORT` + `ride:updated` (deposits refunded) | Home, Booking and My ride show it cancelled |
| Change a ticket's status, merge or resolve it | `POST /admin/support/tickets/{id}/status`, `merge`, `resolve` | `TICKET_UPDATED` or `TICKET_RESOLVED` (with the resolution) | The support request screen updates while open |
| Decide a cash dispute, reverse a no-show or compensation, refund a fare | `POST /admin/support/bookings/{id}/...` | `BOOKING_DEFAULTED`, `NO_SHOW_REVERSED`, `FARE_REFUNDED` + `booking:updated` | Booking and wallet |
| Send a maintenance broadcast | `POST /admin/broadcasts` | `MAINTENANCE` to every user (at least 24 hours ahead) | The maintenance banner on both homes |
| **Change a setting** (rates, commission, driver minimum, match radius) | `PUT /admin/settings/{key}` | **Nothing today: gap G1** | The app reads the settings once after sign-in, so the change appears only after the next sign-in. **Phase A7 closes this gap** (Part D). |
| Create or deactivate an admin; change own password | `/admin/admins`, `/admin/me/password` | not a mobile matter (a deactivated admin's own sessions end) | – |

**The other direction (phone to website)** is already built: the backend sends the admin events `admin:verification_item`, `admin:topup_submitted`, `admin:withdrawal_requested`, `admin:ticket`, `admin:flag` and `admin:counts` to the rooms of the roles that handle them (`docs/socket-events.md`, "Admin events"). The website turns them into queue badges, a toast and refreshed lists (phase A3), so a top-up a passenger submits on the phone appears in the Finance queue within a second.

---

## Part D. Backend and mobile changes this plan needs

Only these. Each one is part of the phase named, and needs the owner's yes before it is built, because it changes the backend or the app.

1. **G1, the live settings (phase A7, backend decision F58, approved and built 2026-12-18).** After `PUT /admin/settings/{key}` succeeds, the backend emits `settings:updated` `{ key }` to every signed-in user (a broadcast to all user sockets). The mobile app's `SettingsProvider` reloads `GET /settings/public` on that event, after a socket reconnect, and when the app returns to the foreground, so new rates, the driver minimum and the match radius show without signing in again. Add the event to `docs/socket-events.md`, a backend test and a mobile live test.
2. **The admin website's origin in CORS.** Development already allows `http://localhost:5173` (`CORS_ORIGINS`). Phase A10 adds the production origin to the deployment notes. This is a configuration change, not code.

Anything else found missing on the backend during a phase (a field, a filter, a sort) goes to the owner under "Outside the plan", with the screen that needs it, before it is built.

---

## Part E. The phases

Each phase lists its goal, the steps, the checks and what "done" means. Every phase also meets the definition of done in A-3.6.

### A1. Project foundation

**Goal:** an empty, correctly configured website that later phases only add to.

1. Create `code/admin` with Vite (React + TypeScript template). Add the libraries of AD2 at their latest stable versions, pinned exactly (AD3). Write `package.json` scripts: `dev` (port 5173), `build`, `preview`, `typecheck`, `lint`, `test`, `test:e2e`, `api:sync`, `api:check`.
2. Strict `tsconfig` (A-3.1), ESLint (TypeScript, React hooks, jsx-a11y, no `console`), Prettier or the project's style, `.editorconfig`, and a `.gitignore` covering `node_modules`, `dist`, `.env*` and the test reports.
3. `src/api/`: `api:sync` (a small script modelled on `code/frontend/scripts/api-sync.cjs`) generates `generated/schema.d.ts`. `client.ts` creates the `openapi-fetch` client with `VITE_API_BASE_URL` + `/api/v1`, adds the token header, turns the error envelope into an `ApiError { status, code, message, details }`, and turns network failures into `NETWORK_ERROR`.
4. `src/theme.ts` (Mantine theme with the EcoRide colours), `src/i18n/en.ts`, `src/lib/format.ts` (money as given + "JOD", Jordan date and time, dates for the reports), with unit tests.
5. The app shell: the layout with a side navigation, a header with the admin's name and role and the account menu, and a content area. The router has placeholder pages, a "not found" page and a "no access" page.
6. Test setup: Vitest + Testing Library + MSW (a typed mock of the admin API, built from the generated types) + an axe helper. Playwright config that starts the backend on `ecoride_test` (rebuilt with the seed first) and the website, signs in with the seed admins (`super`, `support`, `finance`, `verification`, password `Test@1234`), and runs headless Chromium.
7. `code/admin/README.md`: what it is, how to run it beside the backend, the commands, and the rules of this roadmap in short.

**Checks:** all scripts run; the empty shell opens at `http://localhost:5173`; one component test and one Playwright smoke test pass.

**As built (2026-12-17).**

- **Where:** `code/admin`. Files: the configuration (`package.json`, `tsconfig.json`, `eslint.config.js`, `vite.config.ts`, `playwright.config.ts`, `postcss.config.cjs`), `scripts/api-sync.mjs`, `src/api` (typed client, error table, query client, generated types), `src/app` (shell, router, modules of each role), `src/pages`, `src/components/PageState.tsx` (loading, empty and error states), `src/lib/format.ts`, `src/i18n/en.ts`, `src/theme.ts`, `src/test` (MSW server, typed mocks, axe and render helpers) and `e2e` (config, global setup, helpers, smoke test). `code/admin/README.md` explains how to run it.
- **Results:** typecheck, lint (zero warnings), 49 component and unit tests, 16 end-to-end tests (8 tests at each of 1280 px and 1024 px, headless Chromium, against the real backend on `ecoride_test`), `api:check` and a production build all pass. A deliberately bad file proved that the lint rules catch `any`, `console`, `dangerouslySetInnerHTML` and an image without `alt`.
- **Decisions taken in this phase:**
  1. **Three tools are one major version behind the newest**, because the tool that needs them does not support the newer one yet (checked with the installer, not assumed): TypeScript **6.0.3** (typescript-eslint supports it up to 6.0), ESLint **9.39.5** (eslint-plugin-jsx-a11y supports it up to 9; it enforces the accessibility rules of A-3.3) and jsdom **29.1.0** (jsdom 31 needs Node 24.15; this machine has 24.14.1). Everything else is the latest stable at install time, pinned exactly. README, section "Versions", says when to move each one up.
  2. **`@mantine/form` and `vitest-axe` were left out.** AD2 named both Mantine forms and React Hook Form + Zod; two form systems would be redundant, so React Hook Form + Zod it is. `vitest-axe` 0.1.0 types against an old Vitest interface; a 6-line helper on `axe-core` (`src/test/axe.ts`) does the same job.
  3. **The error table covers every backend error code** (116), not only the ones an admin endpoint can return: the API description does not list the codes per endpoint reliably, so a code-by-code list cannot be derived. A test fails when the backend adds a code without a text, or when the table names a code the backend does not have.
  4. **The API client base address is the backend origin only.** The generated paths already start with `/api/v1`, so `VITE_API_BASE_URL` has no `/api/v1` (the roadmap said "base URL + /api/v1").
  5. **The shell lists every module as a preview** while sign-in does not exist (it says so in a banner). Phase A2 replaces `useCurrentAdmin()` with the real session, and then each role sees only its own modules; the menu per role is already implemented and tested.
  6. **The end-to-end stack uses its own ports** (backend 3100, website 5174) and starts from `e2e/global-setup.ts`, so the database is rebuilt before the backend starts (Playwright's own server option starts servers before the setup, and a rebuild under a running backend would break its connections).
  7. **Mantine components are tested with `env="test"`** (its documented way to switch off animations); without it, an open menu stays hidden for the queries of a test.
- **Not done on purpose:** the sign-in (A2); the production bundle is one 598 kB file (184 kB compressed), and splitting it by page is in A10.

### A2. Sign-in, session and roles

**Goal:** an admin signs in, sees only their modules, and the session ends safely.

1. Sign-in page: username and password (`POST /admin/auth/login`), the server's answers shown (wrong credentials, a deactivated account, 429). After sign-in, `GET /admin/me` gives the name and role.
2. The session (A-4.1): the token in memory + `sessionStorage`; restore on refresh with `GET /admin/me`; an automatic sign-out when it expires (from the token's `exp`) and on any 401, with "Your session ended. Sign in again."
3. The account menu: change my password (`POST /admin/me/password`, the password rules shown as the server states them), log out, and log out everywhere (`POST /admin/auth/logout-all`).
4. Roles (AD8): the menu shows the role's modules only; every page has a guard; a page of another role shows "no access" (and the server would refuse it anyway).
5. Tests: sign-in success and each refusal; refresh keeps the session; expiry and 401 sign out; each seed admin sees exactly its menu; a deactivated admin (`support_old`) cannot sign in.

**Checks:** Playwright signs in as each of the four roles and checks the menu; the session survives a refresh and ends on "log out everywhere".

**As built (2026-12-18).**

- **Where:** `code/admin/src/features/auth` (`AuthProvider`, `AuthContext`, `SignInPage`, `AccountMenu`, `ChangePasswordModal`, `RequireAuth`, `RequireModule`, `jwt.ts`, `tokenStorage.ts`, `passwordRules.ts`, `api.ts`), `src/components/AppModal.tsx` and `ConfirmDialog.tsx` (reused by every later phase), the new router and shell in `src/app`.
- **Results:** typecheck, lint (zero warnings), 121 component and unit tests, 50 end-to-end tests (58 defined; 8 are for one width only), `api:check` and the build pass. The end-to-end tests sign in each of the four roles through the page, and check: the menu of each role; wrong password; the deactivated `support_old`; the return to the page asked for; the session surviving a refresh with the token only in `sessionStorage`; a rejected token; a page of another role ("No access"); log out; **log out everywhere** (a second browser tab of the same admin is signed out and the old token answers 401 at the server); change password (wrong current password under its field, the new token kept, the old password stops working); the keyboard use of the account panel; and axe in a real browser on every screen of the phase.
- **Decisions taken in this phase:**
  1. **The account menu is a disclosure (a button that opens a panel of ordinary buttons), not an ARIA "menu".** Mantine's Menu puts an empty focusable helper inside its `role="menu"`, which axe reports as critical (`aria-required-children`) and cannot be changed from outside. Escape closes the panel from the button and from inside it, and focus returns to the button after a dialog from it closes.
  2. **One shared dialog (`AppModal`) built from Mantine's parts.** The ready-made `<Modal title>` has an unnamed close button and a `<header>` title bar that counts as a second page banner; both were found by axe. `ConfirmDialog` (A-2.8) is built now because "log out everywhere" needs it: it names what changes, can require a reason, shows progress, cannot be closed or pressed twice while the request runs, and shows the server's refusal inside itself.
  3. **Real-browser accessibility findings fixed in the theme:** Mantine's "dimmed" text and red were below 4.5:1 on white (now 7.7:1 and 5.9:1); the account button's name did not contain its visible text (now it is named by its content); the toast close button had no name; animations stop when the system asks for reduced motion. jsdom could not see any of these (it cannot measure contrast); the browser tests can, and they now guard them.
  4. **The session:** the token is in memory and `sessionStorage` only (checked by tests: not in `localStorage`, a cookie or the address). It ends at the token's own `exp`, on any 401 that carried the token (a wrong password at sign-in is also a 401 and does not count), on "Log out" and on "Log out everywhere"; each of them empties the query cache so the next admin never sees the previous one's data. If the server cannot be reached after a refresh the token is kept and an error with Try again is shown, instead of signing the admin out. After sign-in the admin goes back to the page that was asked for (only to an address inside the dashboard).
  5. **"Close the socket" (A-4.1) is A3's part:** there is no socket yet. A3's socket provider will connect while the session is open, so ending the session closes it.
  6. **The password rule is checked on the screen with the backend's own rule** (a test compares both on 12 sample passwords). The server stays the judge: a wrong current password (`INVALID_PASSWORD`) is shown under its field, any other refusal in the dialog.
  7. **The sign-in budget of the end-to-end tests:** the backend allows 20 sign-ins per 15 minutes per address and its limit cannot be configured without a backend change, so the setup signs each seed admin in once and caches the tokens; about 16 real sign-ins happen per run.
- **Not done on purpose:** the live socket and the home page queues (A3); the module pages are still placeholders.

### A3. The live layer and the home page

**Goal:** the website shows new work within a second, without reloading.

1. A socket provider: connects with the admin token after sign-in, disconnects on sign-out, signs out on `connect_error` `UNAUTHENTICATED` (a revoked token), and fetches all shown data again after a reconnect (AD7).
2. One map from event to the query keys it invalidates (`src/realtime/invalidation.ts`): `admin:verification_item` invalidates the verification queue, `admin:topup_submitted` the top-ups, `admin:withdrawal_requested` the withdrawals, `admin:ticket` and `admin:flag` the tickets, and `admin:counts` the counts. Unit-tested.
3. The counts: `GET /admin/dashboard/counts` on sign-in, updated by `admin:counts`. Each role's menu items show their badge (pending verification items, pending and overdue top-ups, pending withdrawals, open tickets, open disputes; no SOS, AD6).
4. A toast for each new item of the role ("New top-up from …"), with a link to it. No sound and no browser notifications.
5. The home page per role: the role's queues as cards (count, oldest waiting, a link). Finance sees the overdue top-ups (the 4-hour target, FR03) first.
6. Tests: an event invalidates the right keys and the badge updates; a reconnect refetches; a revoked token signs out.

**Checks:** with the website open as Finance, a passenger submits a top-up through the API (or the app): the badge and the queue update without a reload.

**As built (2026-12-18).**

- **Where:** `code/admin/src/realtime` (`events.ts`, `invalidation.ts`, `toasts.ts`, `socketFactory.ts`, `RealtimeProvider.tsx`, `ConnectionStatus.tsx`) and `src/features/dashboard` (`HomePage`, `QueueCard`, `useCounts`, `badges`, `api`).
- **Results:** typecheck, lint (zero warnings), 179 component and unit tests, 58 end-to-end tests (8 skipped by design: one width only), `api:check` and the build pass. Live checks in a real browser: a top-up and a ticket submitted by the real passenger API change the badge, the toast and the home card without a reload; the toast's "Open" leads to the queue; the counts equal the server's; "log out everywhere" signs the other tab out without a reload.
- **Decisions taken in this phase:**
  1. Every event also invalidates the counts, so a badge never waits for the debounced `admin:counts`.
  2. Events only invalidate queries and carry no data (AD7); payloads are checked with Zod before a toast is shown.
  3. `connect_error` `UNAUTHENTICATED` is first checked with `GET /admin/me`; only a 401 there signs out (a password change in this tab would otherwise race it). A server-side close ("io server disconnect") reconnects after 2 s with the current token.
  4. The token is given to the socket through a function, so every reconnect uses the current token. Sign-out ends the session, which unmounts the provider and closes the socket (A2 note 5).
  5. Each role fetches only its own queues; the Support card says "Next ticket (high priority first)" because that is the backend's order. SOS is not shown or listened to (AD6).
  6. End-to-end infrastructure: Vite 8 allows one dev server per project, so the tests start theirs with `--bypass-lock` and a separate cache folder; the passenger token is cached too (about 17 real sign-ins per run, under the 20 limit).
- **Not done on purpose:** the module pages (A4 onward).

### A4. Verification

**Goal:** the Verification admin reviews applications, renewals and vehicle changes (FR01, UC-ER-18).

1. The queue (`GET /admin/verification/items`): kind (application, renewal, vehicle change), driver, submitted time, oldest first; a filter by kind.
2. The item (`GET /admin/verification/items/{driverId}`): the vehicle details (plate, make and model, colour, seats, type), the documents with their expiry dates, and the document viewer (A-2.9, `GET /admin/documents/{id}/file`) for images and PDFs, with zoom. Insurance only where it applies (new application, vehicle change).
3. Approve (with an optional note) and reject (a required reason code from the backend's list, `VERIFICATION_REJECT` in `src/config/reasonCodes.js`, each with a readable label, and an optional note), through the confirmation dialog (A-2.8).
4. Tests: each kind, the viewer (image and PDF), approve and reject, the refusals (already decided by another admin, missing reason).

**Mobile effect (Part C):** the applicant's phone gets `DRIVER_APPROVED` or `DRIVER_REJECTED`. Check it once by hand with the app on the emulator.

**As built (2026-12-18).**

- **Where:** `code/admin/src/features/verification` (`VerificationPage` the queue, `VerificationItemPage` the item and both decisions, `api.ts`), and two shared pieces for the next phases: `src/components/FileViewer.tsx` with `src/api/files.ts` (the protected-file viewer of A-2.9: fetched with the token, shown from an object URL, image zoom or a PDF frame, revoked on close) and the new options of `ConfirmDialog` (an optional text, its length limit, a disabled confirm button).
- **Results:** typecheck, lint (zero warnings), 200 component and unit tests, browser tests for the phase (13 pass, 3 skipped by design), with axe in the real browser on every screen and dialog at both widths. The browser tests use the real backend: the queue equals the server's count, the viewer shows a real file from an object URL, approving makes the applicant's `GET /driver/profile` say `approved`, rejecting removes the vehicle change, and a second open of a decided item says so.
- **Decisions taken in this phase:**
  1. The kind filter works on the page the server returned (the endpoint has no filter parameter; a change would be a backend change). The queue is small and the page has 20 items, with Previous and Next.
  2. The reject reasons are the backend's six codes (`VERIFICATION_REJECT`) with readable labels; "Other" makes the explanation required, as the server does. The note of an approval is optional and limited to 200 characters, the server's limit.
  3. After a decision the website returns to the queue and shows what the server answered (for an approval, the new re-verification date). An item that another admin decided first gives the server's `ITEM_CHANGED` text inside the dialog; opening a decided item shows "Nothing is waiting for this driver".
  4. The seed has rows for the pending documents but no files, so the viewer shows the server's "file is not available" text for them; the browser tests write small PNG files into `code/backend/storage` (git-ignored) first.
  5. The narrow (1024 px) project now runs first and only reads; the decisions are made once at 1280 px.
- **Not checked by hand:** the `DRIVER_APPROVED` / `DRIVER_REJECTED` notification on the emulator (the backend's own tests cover the dispatch; the website test proves the status the phone reads).

### A5. Finance

**Goal:** the Finance admin handles top-ups, withdrawals and corrections (FR03, UC-ER-15).

1. Top-ups (`GET /admin/finance/topups`): oldest first, with the 4-hour target shown (overdue in red **and** as text); the CliQ reference, the amount, the transfer time, the user; the proof viewer (`.../proof`). Approve (it settles a negative balance and pays unpaid wallet bookings: show what the server answers) or reject with a reason.
2. Withdrawals (`GET /admin/finance/withdrawals`): the payout name and alias; complete (after the CliQ transfer), reject, or mark the transfer as failed, each with what the server requires.
3. Transactions (`GET /admin/finance/transactions`): the ledger, with filters by user, type and date; a reversal (`.../reverse`) with a reason (the ledger is append-only: a correction is a new row).
4. A banned user's payout (`POST /admin/finance/users/{userId}/payout`).
5. Tests: each list and action, the amounts shown exactly as sent, each refusal.

**Mobile effect:** `TOPUP_APPROVED` and the new balance in the app's wallet; `WITHDRAWAL_COMPLETED`.

**As built (2026-12-18).**

- **Where:** `code/admin/src/features/finance` (`TopupsPage`, `WithdrawalsPage`, `TransactionsPage`, `PayoutDialog`, `api.ts`, `useRefresh.ts`). It reuses `FileViewer` (the CliQ proof), `ConfirmDialog` and the shared states from the earlier phases. `lib/format.ts` got `jordanDayStart` and `nextDay` for the ledger's date filters.
- **Results:** typecheck, lint (zero warnings), 225 component and unit tests, 81 browser tests in all (13 skipped by design), `api:check` and the build pass. The Finance browser tests run against the real backend: the queues equal the server's counts, the overdue top-up says "Overdue" in words, the proof is a real file shown from an object URL, and one chain makes every decision: approve the seed's overdue top-up (the ledger gets a completed top-up of 10.00), reject a top-up the passenger submits live (the ledger gets a rejected row), complete the withdrawal (the count drops), then reverse the approved top-up (a new row of -10.00 that points at the original, which stays). Axe passes in the real browser on every page and dialog at 1024 and 1280 px.
- **Decisions taken in this phase:**
  1. **What the server answered is shown after an approval:** the amount, the debts settled (to which driver, for which booking), the bookings paid and, if the balance ran out, the booking it stopped at. The confirmation before it says in words what an approval does (A-2.8).
  2. **"Transfer failed" only logs a note** (the server keeps the withdrawal pending and the money held); the dialog and the toast say so, so nobody expects the row to leave the queue.
  3. **The ledger's date filters are Jordan days:** "from" is the start of that day and "to" is a day that is included, sent as the start of the next day (the server excludes the end). The offset is read from `Intl`, not written down.
  4. **A row is offered "Reverse" only when it is completed and is not itself a reversal and has no reversing row on the page.** The server stays the judge: another admin's reversal or one on another page gives `ALREADY_REVERSED`, shown in the dialog.
  5. **The banned-user payout** is a button on the Transactions page; it needs the server's four-name rule, an alias and a reason, and the server's refusal (`PAYOUT_NOT_ALLOWED`) is shown as it is.
  6. The top-up and withdrawal lists have no paging because the endpoints return the whole queue.
- **Not checked by hand:** `TOPUP_APPROVED` / `WITHDRAWAL_COMPLETED` on the emulator (the backend's tests cover the dispatch).

### A6. Support and moderation

**Goal:** the Support admin resolves tickets and disputes and moderates users and rides (FR02, FR22, UC-ER-16, UC-ER-19).

1. Tickets (`GET /admin/support/tickets`): ordered by priority and date, filters by status and category. The ticket (`.../{id}`): the description, the evidence viewer (`.../evidence`), the booking or ride it is about with its chat and payment records (as the endpoint gives them), the history of the ticket.
2. Ticket actions: set the status, merge into another ticket (never into itself), resolve with a resolution text.
3. Dispute actions on a booking: the cash decision (paid, or not paid → defaulted), reverse a no-show, reverse a compensation, refund a fare, each with its reason and a clear statement of the money that moves.
4. Users (`GET /admin/users`, `GET /admin/users/{id}`): search and filters, the profile, ride history, payment records and flags; suspend, ban and reinstate with a reason, and a summary of the consequences (live bookings and rides are cancelled, sessions end).
5. Rides (`GET /admin/rides/{id}`, opened from a user, a ticket or a booking): the ride, its bookings and its state; force-cancel with a reason.
6. Tests: each action and refusal; the consequence summaries match what the server answers.

**Mobile effect:** `TICKET_UPDATED`, `TICKET_RESOLVED`, `ACCOUNT_SUSPENDED` (the app signs out), `RIDE_CANCELLED_BY_SUPPORT`.

**As built (2026-12-18).**

- **Where:** `code/admin/src/features/support` (`TicketsPage`, `TicketDetailPage`, `UsersPage`, `UserDetailPage`, `RideDetailPage`, `ReasonAction`, `api.ts`, `useRefresh.ts`). Routes: `/support/tickets`, `/support/tickets/:id`, `/support/users`, `/support/users/:id`, `/support/rides/:id` (the ride page is behind the tickets module, so only the Support role opens it). It reuses `FileViewer` (the ticket's evidence), `ConfirmDialog` and the shared states.
- **Results:** typecheck, lint (zero warnings), 242 component and unit tests, 102 browser tests in all (88 passed, 14 skipped by design), `api:check` and the build pass. The Support browser tests run against the real backend (queue with the high-priority ticket in words, ticket, user and ride pages, axe on every page and dialog at 1024 and 1280 px, the Finance admin refused) and one chain makes the decisions: resolve ticket 1, record the cash decision of booking 14 as paid (the server then says paid), reinstate the suspended driver (the server says active), force-cancel ride 4 (the server says cancelled). The pages were not looked at in screenshots in this phase.
- **Decisions taken in this phase:**
  1. **Every action is a button that opens a confirmation** (`ReasonAction`) which says in words what changes, and for money, what moves: suspend, ban, reinstate, force-cancel, status, merge, resolve and the four booking decisions. The server's answer is shown after it (for example how many rides and bookings a suspension cancelled).
  2. **The booking decisions follow the booking's own state:** the cash decision only while the payment is disputed, reverse no-show only for a no-show booking, reverse compensation only for a cancelled one, refund fare only for a completed one. The server stays the judge (`NOT_DISPUTED`, `NOTHING_TO_REVERSE` are shown in the dialog).
  3. **Resolve asks for the resolution text, not a reason:** the server takes `resolution`, which the user reads.
  4. **Suspend is offered to active users, ban to active or suspended ones, reinstate to suspended ones;** a banned or deleted account shows no action.
  5. **The ticket queue has no SOS category** (F57 removed it).
  6. The history of a ticket is its state, resolution and merge target: the endpoint gives no separate event list.
- **Not checked by hand:** `ACCOUNT_SUSPENDED`, `RIDE_CANCELLED_BY_SUPPORT` and the ticket notifications on the emulator (the backend's tests cover the dispatch).

### A7. Super Admin, and the live settings on the phone

**Goal:** the Super Admin manages admins, settings and broadcasts and reads the audit log (FR04), and a settings change reaches every phone at once.

1. Admins (`GET /admin/admins`, `POST /admin/admins`, `.../deactivate`): create with the full name, a username (the server's rule: 3 to 50 of a-z, 0-9, `_` and `.`), a first password (the password rules) and a role; deactivate with a reason (never one's own account). Tell the Super Admin to give the first password to the new admin privately and that the new admin should change it.
2. Settings (`GET /admin/settings`, `PUT /admin/settings/{key}`): the 8 values with their meaning, unit and the server's rule (the hints of `settingsService.js`), the current value, a reason, and the previous value after saving. A rate change says that existing rides keep their own rate.
3. Maintenance broadcast (`POST /admin/broadcasts` with `message`, up to 300 characters, and `downtimeStartsAt`): the start time picked in Jordan time and sent as UTC, at least 24 hours ahead (the server refuses less with `BROADCAST_TOO_LATE`), with a preview of what users will see.
4. Audit log (`GET /admin/audit-log`): newest first, filters by action, admin, target and time; the reason and the old and new values.
5. **Gap G1 (Part D.1), after the owner's yes:** the backend `settings:updated` broadcast and its test, and the mobile app's settings reload (on the event, after a reconnect, on foreground) with a live test.
6. Tests: each screen and action; a settings change appears in the audit log; with G1, a phone signed in before the change shows the new rate.

**Mobile effect:** `MAINTENANCE` shows the banner; with G1, the new settings without signing in again.

**As built (2026-12-18).**

- **Where (website):** `code/admin/src/features/super` (`AdminsPage`, `SettingsPage`, `BroadcastsPage`, `AuditLogPage`, `api.ts`, `useRefresh.ts`); routes `/super/admins`, `/super/settings`, `/super/broadcasts`, `/super/audit-log`, all for the Super Admin only. `lib/format.ts` got `jordanDateTime` (a Jordan date and time as UTC, offset read from `Intl`). `ReasonAction` (Support) takes a `refreshWith` so other features reuse it.
- **Where (G1, owner's yes: "start with A7"; decision F58 in `backend-fixes.md`):** backend `settings:updated` `{ key }` to the room `users:all` after the change commits (`superAdmin.controller.js`, `sockets/events.js`, `docs/socket-events.md`, test in `b10`); app: `src/settings/SettingsContext.tsx` now uses `useServerData` with that event, so the settings reload on the event, after a reconnect and on foreground (smoke test `SE`, live test in `live/realtime.test.ts`). The real `ecoride` database was also altered for F57 (owner's yes the same day).
- **Results:** website: typecheck, lint (zero warnings), 268 component and unit tests, 108 browser tests (92 passed in the full run, 15 skipped by design; the one failure was the cold start of the first page and passed on rerun, so the browser tests now allow 60 s), `api:check` and the build pass. Backend: lint clean, 1304 tests pass (the new one: every connected user hears `settings:updated`, a refused change sends nothing, admins do not get it). App: typecheck and lint clean, 878 smoke tests pass (new section SE), 69 live tests pass (new: a Super Admin changes the electric rate and the signed-in app hears the event and reads the new rate). The Super Admin browser tests run against the real backend: create an admin who can sign in, change the electric rate (the server then holds 0.031), announce maintenance, deactivate the new admin (the old password stops working), and the audit log shows all four, filterable. The pages were not looked at in screenshots in this phase.
- **Decisions taken in this phase:**
  1. **The first password is typed by the Super Admin** (the server's API takes it): the page says to pass it on privately and that the new admin must change it; the confirmation says it is not shown again. Username and password rules are checked before the request with the server's own rules (a test compares them).
  2. **A setting's rule is checked before the request** and the Save button stays off until the value fits; the server stays the judge. The settings test compares the website's patterns with the backend's `RULES` (same samples, same answers) and the lists of keys.
  3. **A rate change says that existing rides keep their rate,** and that the apps read the new value at once.
  4. **The maintenance start is picked in Jordan time** and sent as UTC; the page refuses less than 24 hours ahead before asking, and shows the notice as users will see it. `BROADCAST_TOO_LATE` from the server is shown in the dialog too.
  5. **The audit log shows the reason as written by the server,** which holds the old and new values of a setting change (`key: old -> new. reason`); there is no separate old/new field in the API.
  6. An admin cannot deactivate their own account (no button; the server also refuses with `CANNOT_DEACTIVATE_SELF`), and a deactivated account has no button.
  7. Settings do not have the "previous value" shown in a table column: the previous value is in the confirmation toast after saving (the server answers it) and in the audit log.
- **Not checked by hand:** the maintenance banner and the live rate on the emulator (the app's smoke tests and the live test cover the events).

### A8. Reports

**Goal:** the four reports of FR04 / UC-ER-17 for a chosen date range.

1. A date range picker in Jordan calendar dates, with quick choices (this month, last month, this year).
2. Revenue (Finance and Super Admin): commission collected minus reversed, by month; Active users; Completed rides (by vehicle type); Carbon reduction. Each as numbers, a chart (Mantine Charts) and a table, with "no data" when the range is empty.
3. Export each report's table as CSV, made in the browser from the data shown.
4. Tests: each report, each role's access, an empty range, the CSV content.

**As built (2026-12-18).**

- **Where:** `code/admin/src/features/reports` (`ReportsPage`, `api.ts`, `ranges.ts`, `csv.ts`). One page, `/reports`, for every role: Finance and the Super Admin get the Revenue report too; the others do not get it and the server is not asked for it (the endpoint is Finance and Super Admin only).
- **Results:** typecheck, lint (zero warnings), 281 component and unit tests, `api:check` and the build pass; browser tests in `e2e/reports.spec.ts` against the real backend: Finance's numbers equal the API's for the seed range (rides by type, revenue, active users), Support has three reports, an empty range says "No data" four times, and the CSV file downloaded in the browser holds the table on screen. Axe passes at 1024 and 1280 px. The page was looked at in a screenshot at 1024 px.
- **Decisions taken in this phase:**
  1. **Revenue "by month" is made from one request per calendar month of the range** (each clipped to the range, at most 24 months; the API has no monthly breakdown), plus one request for the whole range for the totals. A longer range shows only the total and says so. This needed no backend change.
  2. **Money is shown exactly as the server sent it.** Only the bar chart converts amounts to numbers to draw the bars; the table beside it has the strings. Every chart has a text label and a table with the same numbers.
  3. **Active users has numbers only, no chart:** it is one number for a window of 12 months.
  4. **Carbon lists the first 100 rides** (the server's limit) and says so; the totals are for all rides. The CSV holds the rides listed.
  5. **CSV is made in the browser** with a byte-order mark for Excel; text that starts with `= + - @` gets a leading apostrophe so a spreadsheet will not run it, numbers are left as they are. Nothing is saved for an empty report.
  6. The range defaults to "this month", with quick choices for last month and this year; dates are Jordan calendar dates, checked before the request.

**Review of A4 to A8 (2026-12-18, a second pass over the code and the decisions).**

- **Fixed (wrong behaviour):**
  1. *Reverse compensation said the money goes the wrong way.* A late cancellation by the driver pays 1.00 JOD from the driver to the passenger (`walletRepo.js`), so the reversal takes it back from the passenger and returns it to the driver. The dialog said the opposite. It also now says nobody is told on the phone (the backend sends no notification for it).
  2. *Merge into a ticket:* the field's error text was the field's own label; it now says "Enter the number of another ticket", accepts only whole numbers and refuses the ticket itself.
  3. *Active users:* the window was shown as ending "01 Jan 2027" for a range ending 31 Dec 2026 (the server sends the exclusive end); it now shows the last day of the range, marked "included", on the page and in the CSV.
  4. *Verification kind filter* only saw the 20 items of the page. The page now asks for 100 (the server's largest), so the filter sees the whole queue in practice, and a note says so when there are more.
  5. *Refund fare* text now says the commission is not given back and that a cash fare has nothing in the ledger to refund (both true in `supportAdminService.js` / `walletRepo.js`).
- **Improved:**
  1. *Types from the backend, not by hand (A-2.1).* The user file (`GET /admin/users/{id}`) was described as `object` with any fields, so the page used hand-written types and casts. The API description now references the real schemas (`User` plus `failedLogins`, a new named `UserDriver`, `WalletTransaction`) with all seven fields required and a real example; a backend test (`b24`) checks that the answer has exactly those fields. The website and the app regenerated their types (no app code changed). This is a correction of the API description only, no behaviour change.
  2. `ActionButton` (was `support/ReasonAction`, used by Super Admin too) moved to `src/components/`, takes the refresh to run explicitly, and also refreshes after a refusal, so a row someone else already decided disappears behind the error.
  3. Shared `Pager` and `LedgerTable` replace six and two copies; ledger rows, driver status and vehicle type are shown in words, not codes; chat lines name the passenger and the driver; the status list offers only the other working statuses; the ride page links each passenger and its Back returns to where Support came from; a dispute past its 3-day deadline says "Overdue" in the queue; the payout name has the server's 150-character limit.
  4. Test mocks of the user file are typed from the API description (they had drifted: `driver: true`, `pendingVehicleChange: null`). New tests cover every fix above. README: what each role can do, the shared components, why the unit tests run one file at a time.
- **Decisions checked:** A4 1 (filter) changed as above; A4 2-5, A5 1-6, A6 1-6, A7 1-7, A8 1-6 and F58 are sound and kept. Two points for the owner: (a) rule A-2.8 says the confirm button "stays disabled until the reason is valid", but the dialogs keep it enabled and say "A reason is required." when it is pressed empty; this is the more accessible pattern (a disabled button cannot be focused and does not explain itself) and is recommended to keep, with the rule's wording changed to match. (b) Revenue by month costs one request per month (up to 24); a monthly breakdown in the revenue endpoint would be cleaner, but it is a backend change and not needed now.

### A9. The admin and the phone together

**Goal:** prove every row of Part C on a real stack, so admin actions are known to reach the mobile app.

1. Cross-app end-to-end tests: for each row of Part C, a test performs the admin action through the website (Playwright, against the backend on `ecoride_test`) and checks the user's side through the API as the mobile app reads it: the notification arrived for that user (socket), and the booking, wallet, ticket or account shows the new state. The mobile app's live-test helpers (`code/backend/tests/helpers/e2e.js`, `code/frontend/live/`) are the model.
2. A device pass, by hand: the website in a browser and the app on the emulator, both on `ecoride_test`, for these rows: driver approval, top-up approval, ticket resolution, suspension, force-cancel, maintenance broadcast, and a settings change (G1). Record the results in `code/frontend/docs/DEVICE_CHECKS.md` (a new section) and in this roadmap.
3. Fix what fails, or report it as a gap.

**As built (2026-12-18).**

- **Results:** the website's checks all pass: typecheck, lint (zero warnings), `api:check`, build, `check:bundle`, 295 component and unit tests, and 152 browser tests (130 passed, 22 skipped by design: decisions are made once, at 1280 px) against the real backend. The backend (1304 tests) and the app (878 smoke, 69 live) were not changed in this round.
- **Where:** `code/admin/e2e/cross-app.spec.ts` (new), phone-side checks added to the decision chains of `verification.spec.ts`, `finance.spec.ts`, `support.spec.ts` and `super.spec.ts`; helpers in `e2e/helpers.ts` (`openPhone`, `asUser`, `userToken`, `freshUserToken`) and `e2e/mint-tokens.cjs`. The phone is a real Socket.io connection with the user's own token plus the same REST calls the app makes. The user tokens are made by the backend's own token code in the global setup (no extra sign-ins: the backend allows 20 per 15 minutes per address).
- **Part C rows proved on the real stack** (the admin action through the website in Chromium, then what the user's side receives and reads):

| Row | Notification / event the phone received | State the app then read |
|---|---|---|
| Approve a driver application | `DRIVER_APPROVED` | `GET /driver/profile` status approved |
| Reject a vehicle change | `VEHICLE_CHANGE_REJECTED` with the reason code | no change waiting, old vehicle kept |
| Approve a top-up | `TOPUP_APPROVED` | wallet balance +10.00 |
| Reject a top-up | `TOPUP_REJECTED` with the reason code | – |
| Complete a withdrawal | `WITHDRAWAL_COMPLETED` | – |
| Reject a withdrawal | `WITHDRAWAL_REJECTED` with the reason | the held amount released |
| Reverse a ledger row | (none, by design) | wallet balance back where it was |
| Suspend a driver | `ACCOUNT_SUSPENDED`; passengers `RIDE_CANCELLED_DRIVER_SUSPENDED`; the socket is closed | the old token gets 401; the booking reads cancelled; after reinstating, a new token works |
| Ban a user | `ACCOUNT_BANNED`; socket closed | old token 401, a new token 403, no Reinstate offered |
| Force-cancel a ride | `RIDE_CANCELLED_BY_SUPPORT` to the driver and the accepted passenger | booking reads cancelled |
| Ticket status / resolve | `TICKET_UPDATED`, `TICKET_RESOLVED` with the text | the ticket the app reads has the status and resolution |
| Cash decision (paid) | `FARE_PAID` + `booking:updated` | booking `paymentStatus` paid |
| Reverse a no-show | `NO_SHOW_REVERSED` to passenger and driver | wallets +1.00 / -1.00 |
| Refund a fare | `FARE_REFUNDED` | wallets +1.35 / -1.35 |
| Reverse a compensation | (none: the backend sends none) | wallets: the driver +1.00, the passenger -1.00 (this also proves the direction fixed in the review) |
| Maintenance broadcast | `MAINTENANCE` with the message | – |
| Change a setting (G1) | `settings:updated` `{ key }` | `GET /settings/public` shows the new rate |

- **Device pass by hand** (Android emulator, Expo Go, the seed driver): top-up approval (balance 12.65 → 17.65 at once), force-cancel (the ride left My rides), maintenance broadcast (the banner), suspension (signed out at once), reinstatement. The admin actions came from the admin API the website calls (the website itself is driven in the browser tests). Results are in `code/frontend/docs/DEVICE_CHECKS.md`. Not done by hand: driver approval and ticket resolution (the automated rows above cover them), real push delivery (FCM), an iPhone.
- **Gaps found:** (1) after a suspension the sign-in screen says "Your session ended. Log in again." and not that the account is suspended (Part C says "with the reason"): the socket closes the session before the app can show `ACCOUNT_SUSPENDED`. A small mobile change, **Outside the plan: needs the owner's yes**. (2) Nothing else failed; no admin action was found that does not reach the phone, except the two the backend does not notify on purpose (ledger reversal, compensation reversal).


### A10. Hardening, accessibility and deployment

**Goal:** ready to deploy and to present.

1. Accessibility pass: axe on every page with no serious issue; keyboard-only walk through each module; screen-reader labels on tables, dialogs and viewers.
2. Performance: each module loaded on demand (route-level code splitting); the main bundle size reported; long lists paged as the API pages them.
3. Security: the production CSP and security headers (A-4.2), and a check that no token or secret is in the bundle, the URLs or the logs.
4. Deployment notes: `npm run build` produces static files; served by Nginx on the Oracle VM (same server as the backend, its own host name or path); `VITE_API_BASE_URL`; the backend's `CORS_ORIGINS` gets the website's origin; HTTPS only (NFR03).
5. Final documentation: README, this roadmap's progress table, and the list of changes the owner makes in the requirements document (if any), in `documentation/backend-fixes.md` section 5.

**As built (2026-12-18).**

- **Accessibility:** axe runs on every page and dialog in the component tests and in the real browser (since A2). New: `e2e/keyboard.spec.ts` walks the Tab key through every page of every role (a name and a visible focus ring at every stop), checks that a dialog takes the focus, keeps it, closes with Escape and gives it back, and that tables and dialogs have names. A **"Skip to the main content" link** is now the first stop (WCAG 2.4.1); it was missing.
- **Performance:** every module is loaded when first opened (`src/app/router.tsx`). The main file went from 1,384 kB to 809 kB (248 kB gzipped); the charts library (470 kB, 130 kB gzipped) loads only with Reports; each other page is 1 to 9 kB. The unused `@mantine/dates` and `dayjs` were removed (the stylesheet is 36 kB smaller). Lists are paged as the API pages them (Previous / Next).
- **Security:** `deploy/securityHeaders.ts` is the one source of the production headers: a Content-Security-Policy (scripts only from the site, no inline script, no eval; connections only to the site, the API and its socket; no framing), `nosniff`, `X-Frame-Options`, no referrer, a permissions policy, and HSTS in Nginx. `npm run preview` serves the build with them. `e2e/csp.spec.ts` runs the production build with these headers in the browser: the pages (a dialog, the charts, the live socket) work with **no policy violation**, an injected inline script does not run, the token is only in `sessionStorage`. It found one real problem: Zod tried `new Function`, which the policy refuses (reported as a violation although Zod fell back); fixed by telling Zod not to (`src/zodConfig.ts`). `npm run check:bundle` (with its own test) fails if `dist/` holds a token, a private key, an API key, the seed password or a source map. The Nginx server block and header snippet are in `deploy/`; a test checks that the snippet says what the browser tests ran with.
- **Deployment notes:** README section "Deploy (production)": build with the API address, check the bundle, copy `dist/` to the VM, Nginx, `CORS_ORIGINS`, HTTPS only, how to check, how to roll back.
- **Decision (needs the owner's yes, not done):** the **styles may be inline** (`style-src 'unsafe-inline'`) because Mantine writes styles into the page at run time. Scripts are strict. Removing it would need a nonce from the server; it is the usual price of this library and the risk is low, but it is a weaker policy than the roadmap's "strict" wording, so it is reported here.
- **Not done:** the production deployment itself (no server was given); a screen-reader run by ear (the labels, names and roles are checked by axe and the keyboard test, but no NVDA or VoiceOver session was done).

---

## Sources for the practices above

- TanStack Router, role-based access control: <https://tanstack.com/router/latest/docs/how-to/setup-rbac>
- Bulletproof React (feature folders, server-state with TanStack Query, RBAC in the UI): <https://github.com/alan2207/bulletproof-react>
- TkDodo, Using WebSockets with React Query (invalidate on events): <https://tkdodo.eu/blog/using-web-sockets-with-react-query>
- openapi-react-query / openapi-fetch (typed client from openapi-typescript): <https://www.npmjs.com/package/openapi-react-query>
- Auth0, token storage in browser apps: <https://auth0.com/docs/secure/security-guidance/data-security/token-storage>
- Curity, SPA security best practices: <https://curity.io/resources/learn/spa-best-practices/>
- Smashing Magazine, managing dangerous actions in user interfaces: <https://www.smashingmagazine.com/2024/09/how-manage-dangerous-actions-user-interfaces>
- W3C, WCAG 2.2: <https://www.w3.org/TR/WCAG22/>
