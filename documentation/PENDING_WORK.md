# EcoRide: pending work

**Written 2026-12-19, for the owner and for the agent that continues the work.** It lists everything that still has to be done in EcoRide, found by reading every roadmap, plan, task list and technical note and checking the claims against the source code. The finished plans are in [`Archive/`](Archive/ARCHIVE_SUMMARY.md).

## How to read this file

Every item has one of four states:

| State | Meaning |
|---|---|
| **Completed** | Done, and checked in the code or in a recorded test result. Listed only so nobody redoes it. |
| **Partially implemented** | Part of it works. The item says what exists and what remains. |
| **Not implemented** | Nothing of it exists yet. |
| **Requires verification** | The documents disagree, or the fact cannot be checked from the files (for example, the text inside `EcoRide x4.docx`). |

Every item names the **source file** it came from. "Source" paths are relative to the project root unless they start with `Archive/` (that is `documentation/Archive/`).

## What was checked, and what was not

- **Checked in the code:** WhatsApp sender (`code/backend/src/config/app.js`), push registration in the app (`code/frontend/src`), deployment files (`code/backend`, `code/admin/deploy`), the sign-in message after a suspension (`code/frontend/src/shell/AppShell.tsx`), the SOS removal (`code/backend/src`, `schema.sql`, both apps), the fare constants (F56), the search `nearby` result (F55), the tile proxy (B30), the settings broadcast (F58).
- **`EcoRide x4.docx` was not opened, not read and not touched** (as instructed). What is known about it comes only from the file's date (last saved 2026-11-30, from the file system) and from what the other documents say. Everything about its content is therefore "Not implemented" only where the decision is newer than that date, and "Requires verification" otherwise.
- **Tests were not re-run for this document.** The numbers quoted are the last recorded ones (backend 1,304 tests, app 878 smoke and 69 live tests, admin website 295 component tests and 152 browser tests, all passing when last run on 2026-12-18).

## Where the project stands

| Part | State | Evidence |
|---|---|---|
| Database (14 phases) | **Completed** | `Archive/database-roadmap.md` (all 14 done 2026-11-29); `code/DataBase/` schema, seed and checks; the real `ecoride` database was altered for F56 and F57 with the owner's yes. |
| Backend, phases B1–B26, B28, B29, B30 | **Completed** | `Archive/backend-roadmap.md` progress table; F56 constants (`MIN_FARE_CENTS`, `RIDE_FEE_CAP_PERCENT`), F55 `nearby`, the tile route and `settings:updated` exist in `code/backend/src`. |
| Backend, phase **B27** (WhatsApp OTP) | **Not implemented** | See B1 below. |
| Mobile app, integration phases 1–12 | **Completed** | `code/frontend/docs/INTEGRATION_ROADMAP.md` Part F and Phase 12 "As built"; later UI reworks in `DRIVER_UI_PLAN.md` and `PASSENGER_UI_PLAN.md`. |
| Mobile app, phase 13 (push) | **Partially implemented** | See C1 below. |
| Admin website, phases A1–A10 | **Completed (built and tested), not yet approved by the owner** | `Archive/admin-roadmap.md` progress table; `code/admin`. |
| Requirements document `EcoRide x4.docx` | **Not up to date** | Section A. |
| Deployment of any part | **Not implemented** | B2. |

---

## A. Documentation updates

### A1. Changes to make in `EcoRide x4.docx` (the owner makes them; nobody else edits it)

**Why "Not implemented":** the document was last saved on 2026-11-30. Each decision below was taken on or after 2026-12-01, so it cannot be in the document.

#### From `documentation/backend-fixes.md`, section 5 (numbers are that list's own)

| # | Change to make | Decision | State |
|---|---|---|---|
| 1 | Update the "Table of tables": it stops at FR23, NFR06 and UC-21, but the body has FR24–FR26, NFR07 and UC-22–UC-26. | F3 | Not implemented |
| 2 | FR11, FR16 and NFR02: say "every 5 seconds". | F4 | Not implemented |
| 3 | FR20 ride states: add "In Progress → Cancelled: Support force-cancels for safety". Booking states: add "On Board → Cancelled: ride force-cancelled by Support" and "Accepted → Cancelled: ride ended while the passenger had not boarded". | F5, F26 | Not implemented |
| 4 | FR21 exception 2: the planned segment is measured along the ride's stored OSRM route, so no OSRM call is needed at booking. | F6 | Not implemented |
| 5 | FR03 exception 1: "already been used" means used by a pending or approved top-up; a rejected top-up's reference can be submitted again. | F7 | Not implemented |
| 6 | FR02: describe what an account suspension does, and the Finance payout for banned users. | F8, F9 | Not implemented |
| 7 | UC-20 step 5: "issuing a refund" and "reversing a deposit forfeit or penalty" are reversals; "applying a penalty" means suspension or ban. | F10 | Not implemented |
| 8 | FR12 and FR19: the rating reminder is shown by the app. | F11 | Not implemented |
| 9 | FR25 and UC-23: a deleted driver's plate is released. | F12 | Not implemented |
| 10 | NFR03: give the per-IP limits and say "per rolling 24 hours". | F21, F27 | Not implemented |
| 11 | Optional: mention bilingual push notifications under NFR04. | F13 | Not implemented (optional) |
| 12 | FR25 / UC-07: add "change password" (current + new password) to the profile and settings options. | F51 | Not implemented |
| 13 | UC-21 step 5a: add "unless the user withdraws the whole available balance". | F52 | Not implemented |
| 15 | FR23 / UC-20: the chat opens with the request (pending), so the driver can ask before accepting or rejecting. **This replaces row H9 below** where the two differ. | F54 | Not implemented |
| 16 | FR07 / UC-03: add a third exception: when no ride passes near both points, show the rides going the passenger's way (similar pick-up, then similar drop-off, then the closest routes), each with the meeting point. | F55 | Not implemented |
| 17 | FR21: starting rates 0.025 JOD/km (electric) and 0.050 (hybrid), also in the setting-table description of the schema; "a fare is never below 0.05 JOD". FR17: commission 0.10 JOD by default (Super Admin can change it), never more than 20% of the fares the ride earned. | F56 | Not implemented |
| 18 | Remove SOS: delete FR26 and UC-25 (SOS button, SOS ticket, call to 911), the SOS counter and alert in the admin dashboard, and the `sos` ticket category and its location from the database description. | F57 | Not implemented |
| 19 | Live settings: in FR21 (and FR17, FR13, FR07 where the Super Admin changes a value) add "a change reaches every signed-in app at once". Describe the admin website (FR04): Verification, Finance (top-ups, withdrawals, transactions), Support (tickets, users, rides), Super Admin (admins, settings, broadcasts, audit log) and Reports for every role, with Revenue for Finance and Super Admin only; the CSV export is made in the browser. | F58 | Not implemented |

Source of all rows above: `documentation/backend-fixes.md`, section 5, and the decision named in the last columns (same file, sections 2 to 4).

#### From `code/frontend/docs/INTEGRATION_ROADMAP.md`, Part H (item 14 of the list above points here)

| # | Where in X4 | Change to make | State |
|---|---|---|---|
| H1 | FR06, UC-ER-01 step 2, FR25, NFR03 | State the password rule (8–64 characters, at least one letter and one digit) and that a phone number is a Jordanian mobile, stored as `+9627XXXXXXXX`. | Not implemented |
| H2 | UC-ER-02 step 4 | The last-used mode is stored on the server, so the right home opens after a logout, a reinstall or a new device. Optional: the app shows the attempts left before the 5-failure lock. | Not implemented |
| H3 | UC-ER-11, NFR04, limitations | Push on iOS needs the paid Apple Developer Program: in the delivered project push works on Android only; on iOS the events arrive as in-app notifications while the app is open. | Not implemented |
| H4 | UC-ER-11 | The Notifications screen lists the notifications of the current session (newest first); the server keeps no history. A maintenance broadcast shows a banner on the home screen until dismissed. | Not implemented |
| H5 | UC-ER-07, FR25 | Add "log out on all devices"; the role switch is offered only to an approved (or suspended) driver. | Not implemented |
| H6 | FR01, FR13, UC-ER-15, UC-ER-18 | The driver application fields (plate, model, colour, type, seats 2–9, two licences with expiry dates after today, insurance, terms; files JPEG, PNG or PDF up to 5 MB), the renewal and vehicle-change rules; there is no "vehicle year". | Not implemented |
| H7 | FR14, UC-12, UC-13, UC-22, UC-24, FR18, FR24 | The ride rules: departure 90 minutes to 7 days ahead; seats; at most 5 stops each adding at most 15 km; at most 4 active rides; minimum driver balance; no overlaps; not after re-verification; free cancellation 12 hours or more before departure, otherwise the driver pays 1.00 JOD to each accepted passenger. | Not implemented |
| H8 | FR07–FR10, FR15, UC-03, UC-04, UC-14 | The booking rules: the 1.00 JOD deposit, at most 3 pending requests per passenger and 8 per ride, a ride must leave in 60 minutes or more, 1 km match radius, request expiry (12 hours or 30 minutes before departure), the cancellation windows and their costs, the driver's free removal within 10 minutes. | Not implemented |
| H9 | FR23, FR11 | The chat rules: 1–1000 characters, kept one month, closes when the passenger boards or the booking ends. **The text "opens when the driver accepts" is outdated: use row 15 above (opens when pending, F54).** | Not implemented (with a conflict to resolve first) |

#### From `Archive/database-roadmap.md`, Part A (written 2026-11-29, before X4's last save)

| Source item | Change | State |
|---|---|---|
| Part A item 1 | Rename section 4.5 to "Class Diagram and Database Schema" and 4.5.2 to "Database Schema Diagram", with the schema diagram as its figure. | **Requires verification** (done or not cannot be seen without opening X4). |
| Part A item 4, FR05 | The emission ratios: EF_hybrid and EF_electric are 0.65× and 0.47× EF_petrol (0.110 and 0.080 against 0.170), not 0.80× and 0.27×. | **Requires verification.** `backend-fixes.md` F1 says X4 "already contains" the changes of the old sync list, which suggests it was done. |
| Part A item 4, FR03/FR17/FR13 | The 0.10 JOD commission and the 5 JOD driver minimum are admin-editable settings, not fixed amounts. The 1 JOD deposit stays fixed. | **Requires verification** (same reason). |
| Part A item 4, UC-11 | Admin alerts go to the dashboard, not to mobile push. | **Requires verification** (same reason). |
| Part A item 2 (optional) | Mark the class diagram's derived fields (`ratingAvg`, `ratingCount`, `fareMin`, `fareMax`, `expiresAt`, `flaggedForReview`, `shareTrip`) as derived. | **Requires verification** (optional). |

#### One more figure to check

| What | Why | State |
|---|---|---|
| The class diagram figure in X4 (Fig. 22) | It was drawn before the SOS removal (F57) and `documentation/classDiagram.md` still shows `triggerSOS()` (A2, row 1). If the figure is redrawn from that file, correct the file first. | **Requires verification** (source: `Archive/database-roadmap.md` Part A item 1; `documentation/classDiagram.md`). |

### A2. Corrections to the other documents (not X4)

| # | Document | What is wrong or stale | Source of the finding | State |
|---|---|---|---|---|
| 1 | `documentation/classDiagram.md`, line 126 | Still lists `triggerSOS()` although SOS was removed (F57). | `documentation/backend-fixes.md` F57 (checked in the file) | Not implemented |
| 2 | `code/frontend/docs/INTEGRATION_ROADMAP.md`, Part F table | Phases 2, 3 and 5 still say "done, waiting for approval" and phase 1 mentions an open MySQL root-login problem, but the same file says phases 1–8 were approved (2026-12-13) and phases 9–12 run on the owner's instruction. | The file itself (Part F, status line) | Requires verification (which statuses the owner wants) |
| 3 | `code/frontend/docs/DEFERRED_ISSUES.md`, table | DI-07, DI-27 and DI-32 are still listed as open, but INTEGRATION_ROADMAP Phase 12 "Docs" says they were closed (and DI-20, DI-34, DI-36 re-targeted). | `code/frontend/docs/INTEGRATION_ROADMAP.md` Phase 12 | Requires verification |
| 4 | `Archive/admin-roadmap.md` | Progress table says every phase "waits for the owner's approval". Update when the owner approves (D1). Rule A-2.8 says the confirm button "stays disabled until the reason is valid" but the dialogs keep it enabled and show "A reason is required." (D2). Rule A-4.2 says a "strict" policy but styles may be inline (D3). | `Archive/admin-roadmap.md` (A-2.8, A-4.2, review of A4–A8, A10 "As built") | Not implemented (needs the owner's decisions D1–D3) |
| 5 | `code/admin/package.json`, `description` | Points to `documentation/admin-roadmap.md`, now `documentation/Archive/admin-roadmap.md`. Left unchanged because it is application configuration. | This reorganisation | Not implemented (harmless) |
| 6 | `code/backend/README.md`, `code/backend/load/RESULTS.md` | Say the WhatsApp sender "comes in phase B27" and that the load test did not use `OTP_TRANSPORT=whatsapp`. Update when B27 is done. | `code/backend/README.md` lines 41, 93, 291; `RESULTS.md` line 17 | Part of B1 |
| 7 | `CLAUDE.md` (root), "Backend status (2026-12-01)" paragraph | Dated 2026-12-01; still accurate for the backend (checked against the progress table) but it does not mention B30. | `Archive/backend-roadmap.md` progress table | Requires verification (cosmetic) |

---

## B. Unimplemented tasks

| # | Task | Component | Source | State |
|---|---|---|---|---|
| B1 | **WhatsApp Cloud API OTP sender (backend phase B27).** Build the real sender (`src/integrations/otp/whatsapp.js`), the `smoke:whatsapp` script, its fake Graph server for tests, then run the smoke check with a real test number and the load test again with `NODE_ENV=production OTP_TRANSPORT=whatsapp`. **It blocks production use:** the console sender is refused when `NODE_ENV=production`, and `OTP_TRANSPORT=whatsapp` currently throws "WhatsApp sender not built yet (B27)", so a production server cannot send any code (registration, login unlock, password reset, phone change, account deletion). **Needs the owner first (M7):** a Meta developer account and app, the WhatsApp product, the test phone number and its Phone number ID, a permanent access token, an approved authentication template with a copy-code button, up to 5 verified test numbers. | Backend | `Archive/backend-roadmap.md` (progress table row B27, M7, phase B27 at line 1995 on); `documentation/backend-fixes.md` F16, F25 | **Not implemented.** Checked: `code/backend/src/config/app.js:69`; no WhatsApp file in `src/integrations`. |
| B2 | **Deployment of the platform.** Docker images, the Oracle Cloud VM, Nginx with HTTPS, daily database backups, UptimeRobot on the health endpoint, switching to migrations after the first deployment (D7), MySQL 8.4 in production (the 8.4 test run itself is done). The plan said "a separate deployment roadmap follows"; **that roadmap was never written**, so the first task is to write it. The mobile app also needs HTTPS in production (it stores a token). | Backend, database, app | `documentation/backend-fixes.md` F17; `Archive/database-roadmap.md` D7, D8; `code/frontend/docs/INTEGRATION_ROADMAP.md` Phase 12 "Outside work that remains" | **Not implemented.** Checked: no Dockerfile or server configuration for the backend in `code/backend`; `docker-compose.yml` only runs the two map services. The health endpoint exists (B2). |
| B3 | **Optional hardening: sign-in with an HttpOnly cookie instead of a bearer token for the admin website.** Recorded as "a possible later hardening step, not part of this plan". Needs a backend change and CSRF protection. | Admin, backend | `Archive/admin-roadmap.md` AD5 | **Not implemented** (optional; no commitment) |

Nothing else from the database, backend, mobile and admin roadmaps is missing: every other phase is complete (see the table at the top). No backend, database or admin task other than B1 to B3 was found unimplemented.

---

## C. Partially implemented tasks

| # | Feature | Already implemented | What remains | Source | State |
|---|---|---|---|---|---|
| C1 | **Push notifications on the phone** (UC-11) | Backend: the FCM sender with bilingual texts and retries (F13, F15), `PUT` and `DELETE /me/device-token`, the notification catalogue, a dry-run send that proved the credentials (`smoke:fcm`). App: the in-app notification list over Socket.io, the catalogue that opens the right screen. | App: ask the notification permission, get the native FCM token (`getDevicePushTokenAsync`), send it to the backend after sign-in and delete it on sign-out, do not show a push twice, open the right screen on tap. Needs the owner's `google-services.json` and a development build (Expo Go cannot receive FCM). Then the real test: a top-up rejected through the admin API arrives as a push within 5 seconds in the background. Real delivery to a phone has **never** been tested. iPhone push is out of scope (needs a paid Apple account, D8). | `code/frontend/docs/INTEGRATION_ROADMAP.md` Phase 13, D8; `code/frontend/docs/DEFERRED_ISSUES.md` DI-34; `documentation/backend-fixes.md` F42; `Archive/backend-roadmap.md` M8 | **Partially implemented.** Checked: no `getDevicePushTokenAsync` call in `code/frontend/src`. |
| C2 | **Suspension and ban reason on the phone** | A user who tries to sign in while suspended or banned sees the reason text (`ACCOUNT_SUSPENDED`, `ACCOUNT_BANNED` in `src/api/errors.ts`). Sessions end at once on the server. | A user who is **signed in** when suspended is signed out with the generic "Your session ended. Log in again." instead of the reason (the socket closes the session before the app can read `ACCOUNT_SUSPENDED`). The admin plan says the sign-in screen should show the reason. A small mobile change that needs the owner's yes. | `Archive/admin-roadmap.md` Part C (suspend row) and A9 "Gaps found"; checked in `code/frontend/src/shell/AppShell.tsx:70` | ✅ **COMPLETED 2026-12-19 ✅** `AppShell` now remembers the `ACCOUNT_SUSPENDED` / `ACCOUNT_BANNED` notification (`src/notifications/useStoppedAccount.ts`) and the sign-in screen shows it, with the reason, when the session is refused; tests U2c and U2d. Seen on the Pixel 8 emulator (a fresh sign-in, then a suspension: "Your account was suspended: Repeated late cancellations"). If the phone had no live connection when the suspension happened, it still shows the generic message. |
| C3 | **Deployment of the admin website** | Production build, `check:bundle`, the Content-Security-Policy and security headers (`deploy/securityHeaders.ts`, `deploy/security-headers.conf`), the Nginx server block (`deploy/nginx.conf`), a deploy section in `code/admin/README.md`, and browser tests of the production build with those headers. | Put it on a real server: a server and a host name (the owner), build with the API address, copy `dist/`, set the website's origin in the backend's `CORS_ORIGINS`, HTTPS only, check the console for CSP messages, roll-back plan. | `Archive/admin-roadmap.md` A10 (step 4, "Not done"), Part D item 2; `code/admin/README.md` "Deploy (production)" | **Partially implemented** |
| C4 | **Accessibility of the admin website** | axe on every page and dialog (component tests and the real browser), a keyboard-only walk of every page of every role, a skip link, named tables and dialogs. | A session with a real screen reader (NVDA or VoiceOver) by ear. | `Archive/admin-roadmap.md` A10 "Not done" | **Partially implemented** (manual part open) |
| C5 | **Admin and phone together** (A9) | 17 admin actions proved against a real backend (what the user's phone receives and reads). A hand pass on the Android emulator: top-up approval, force-cancel, maintenance banner, suspension, reinstatement. | By hand: driver approval and ticket resolution (only the automated tests cover them), real push delivery (needs C1), an iPhone. | `Archive/admin-roadmap.md` A9 "As built"; `code/frontend/docs/DEVICE_CHECKS.md` | **Partially implemented** |
| C6 | **Device checks of the mobile app** | Android emulator (Pixel 8, Expo Go), English and part of Arabic: sign-in, wallet, tiles through the proxy, support requests, role colours, the date-and-time sheet. Automated: 882 smoke and 69 live tests (the live tests were not re-run after 2026-12-18). | iPhone rows (the owner): DEVICE_CHECKS Parts A, R, I, J, D and the "Integration final pass" rows P1–P12. A physical Android phone (a teammate), DI-20: RTL, keyboards, hardware Back, screen readers, startup, measurements D1–D9. Rows that need a real device: P10 the whole trip with a GPS fix, P11 the Share sheet, P12 pull to refresh on the Wallet (DI-36). DI-08 iOS check of the logout overlay. DI-05, DI-06, DI-18 verified on iOS, Android unverified. | `code/frontend/docs/DEVICE_CHECKS.md`; `code/frontend/docs/DEFERRED_ISSUES.md` DI-05, DI-06, DI-08, DI-18, DI-20, DI-34, DI-36 | **Partially implemented** (manual device work open) |
| C7 | **Leftover of the SOS removal in the admin website** | SOS is removed from the backend, the schema, the real database, the mobile app and the admin pages; tests check that the admin site ignores the SOS event. | `code/admin/src/lib/labels.ts` line 8 still has a label `sos: 'Emergency'` for a ticket category that no longer exists. Harmless; remove it, or confirm it is kept to read old data. | F57; found while checking `sos` in all source folders | ✅ **COMPLETED 2026-12-19 ✅** The label line was removed (no other file used it; admin typecheck and lint clean, tests pass). |

---

## D. Decisions that wait for the owner

These are not tasks the agent may start. Each needs the owner's yes or a choice.

| # | Decision | Recommended | Source |
|---|---|---|---|
| D1 | ~~**Approve admin phases A1–A10** (the progress table still says "waiting for the owner's approval").~~ **Decided 2026-12-19: approved (the admin roadmap table is updated). ✅ COMPLETED** | Approve, then the table is updated. | `Archive/admin-roadmap.md` progress table |
| D2 | ~~Rule A-2.8: keep the confirm button enabled and show "A reason is required." (more accessible: a disabled button cannot be focused and does not explain itself) and change the rule's wording, or make the button disabled as the rule says.~~ **Decided 2026-12-19: keep as built; the wording of rule A-2.8 is changed (done). ✅ COMPLETED** | Keep as built; change the wording. | `Archive/admin-roadmap.md` review of A4–A8, point (a) |
| D3 | ~~Content-Security-Policy: keep `style-src 'unsafe-inline'` (Mantine writes styles at run time; scripts stay strict) or use a server-issued nonce (more work).~~ **Decided 2026-12-19: keep as is. ✅ COMPLETED** | Keep. | `Archive/admin-roadmap.md` A10 "Decision" |
| D4 | ~~The suspension reason on the phone (C2): approve the small mobile change.~~ **Decided and done 2026-12-19.** | Done. | `Archive/admin-roadmap.md` A9 "Gaps found" |
| D5 | ~~Optional: a monthly breakdown in the revenue endpoint (today the website makes one request per month, up to 24; it works without any backend change).~~ **Decided 2026-12-19: not needed. ✅ COMPLETED** | Not needed now. | `Archive/admin-roadmap.md` review of A4–A8, point (b) |
| D6 | ~~Optional: a confirmation before the role can be switched while the driver's ride is in progress (the ride continues on the server, but the driver no longer sees the Active ride screen until switching back).~~ **Decided 2026-12-19: add it (small). ✅ COMPLETED 2026-12-19:** Settings > Switch role asks "A ride is in progress ... Switch anyway?" first (tests E1b, E1c). | Worth adding; small. | `code/frontend/docs/DEVICE_CHECKS.md` ("Found in this pass") |
| D7 | ~~Which of the app's own plan files to archive too: `code/frontend/docs/DRIVER_UI_PLAN.md` and `PASSENGER_UI_PLAN.md` (finished reworks) and `INTEGRATION_ROADMAP.md` (finished except phase 13). They are in the app's folder, so they were not moved.~~ **Decided 2026-12-19: do it. ✅ COMPLETED 2026-12-19 for the two finished UI plans:** `DRIVER_UI_PLAN.md` and `PASSENGER_UI_PLAN.md` are now in `code/frontend/docs/Archive/` (links updated). `INTEGRATION_ROADMAP.md` stays where it is because phase 13 (push) is not finished. | Move them to an `Archive` there when D1–D4 are decided. | This reorganisation |

### Optional ideas that were recorded in the plans (not requirements; do not start without a decision)

| Idea | Source | State |
|---|---|---|
| Show or hide the password while typing | `code/frontend/docs/INTEGRATION_ROADMAP.md` Phase 1 "Optional, not done" | Not implemented |
| Open a submitted driver document back to the user; show the time left before re-verification | same, Phase 5 | Not implemented |
| Show a top-up proof back to the user; a transfer time that defaults to now | same, Phase 4 "Optional, proposed" | Not implemented. (The new date-and-time sheet starts on the last allowed time, not "now".) |
| A map the user can pan inside the ride form | same, Phase 6 | Requires verification (the driver redesign may have changed the form) |
| Pending-request counts on the Driver home cards; a Messages tab for the passenger | same, Phases 6–8 | Likely done by the later rework (the passenger app has a Messages tab; `DRIVER_UI_PLAN.md` Round 2 adds a Requests badge): **Requires verification** |

---

## E. Things only the owner can supply

| What | Needed for | Source |
|---|---|---|
| A Meta developer account and the WhatsApp Cloud API credentials and template (M7) | B1 | `Archive/backend-roadmap.md` M7 |
| `google-services.json` from the Firebase project, and a development build | C1 | `code/frontend/docs/INTEGRATION_ROADMAP.md` Part E row 13 |
| A server (Oracle Cloud VM) and a host name | B2, C3 | `documentation/backend-fixes.md` F17; `Archive/admin-roadmap.md` A10 |
| An iPhone for the device rows, and a teammate's physical Android phone | C6 | `code/frontend/docs/DEVICE_CHECKS.md` |
| The edits to `EcoRide x4.docx` of section A1 | A1 | This file |
