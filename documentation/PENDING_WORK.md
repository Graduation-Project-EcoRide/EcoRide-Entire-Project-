# EcoRide: pending work

Everything still to do in EcoRide, for the owner and for the agent that continues the work.
Written 2026-12-19 by checking every roadmap and plan against the code. Finished plans are in [`Archive/`](Archive/ARCHIVE_SUMMARY.md).

**States used:** ✅ Done · 🟡 Partly done · ⬜ Not done · ❓ Needs checking · ❌ Cancelled

**Paths:** relative to the project root; `Archive/` means `documentation/Archive/`.

---

## Contents

1. [Where the project stands](#1-where-the-project-stands)
2. [Open tasks](#2-open-tasks)
3. [Partly done](#3-partly-done)
4. [Changes to make in `EcoRide x4.docx`](#4-changes-to-make-in-ecoride-x4docx)
5. [Corrections to other documents](#5-corrections-to-other-documents)
6. [What only the owner can supply](#6-what-only-the-owner-can-supply)
7. [Optional ideas](#7-optional-ideas)
8. [Done or cancelled (kept so nobody redoes them)](#8-done-or-cancelled)
9. [Notes on how this file was made](#9-notes-on-how-this-file-was-made)

---

## 1. Where the project stands

| Part | State |
|---|---|
| Database (14 phases) | ✅ Done |
| Backend B1–B26, B28–B30 | ✅ Done |
| Backend B27 (WhatsApp OTP) | ⬜ Not done → task B1 |
| Mobile app, phases 1–12 | ✅ Done |
| Mobile app, phase 13 (push) | ❌ Cancelled (F59) |
| Admin website A1–A10 | ✅ Done, approved 2026-12-19 |
| `EcoRide x4.docx` | ⬜ Not up to date → section 4 |
| Deployment | ⬜ Not done → task B2 |

---

## 2. Open tasks

### B1. WhatsApp OTP sender (backend phase B27) ⬜

- **What:** build the real sender `src/integrations/otp/whatsapp.js`, a `smoke:whatsapp` script and a fake Graph server for tests. Then run the smoke check with a real test number, and run the load test again with `NODE_ENV=production OTP_TRANSPORT=whatsapp`.
- **Why it matters:** a production server cannot send any code without it (sign-up, unlock, password reset, phone change, account deletion). The console sender is refused in production, and `OTP_TRANSPORT=whatsapp` throws "not built yet".
- **Blocked on the owner (M7):** a Meta developer account and app, the WhatsApp product, a test number and its Phone number ID, a permanent token, an approved authentication template with a copy-code button, and up to 5 verified test numbers.
- **Source:** `Archive/backend-roadmap.md` (B27, M7); `backend-fixes.md` F16, F25. Checked: `code/backend/src/config/app.js:69`.

### B2. Deploy the platform ⬜

- **What:** Docker images, a server, Nginx with HTTPS, daily database backups, UptimeRobot on `/health`, migrations after the first deployment (D7), MySQL 8.4 in production. The app needs HTTPS in production.
- **First step:** write the deployment roadmap. It was promised but never written.
- **Note:** Oracle Cloud refused the owner's card (2026-12-19), so the server choice is open again.
- **Source:** `backend-fixes.md` F17; `Archive/database-roadmap.md` D7, D8. Checked: no backend Dockerfile; `docker-compose.yml` only runs the map services.

### B3. Admin sign-in with an HttpOnly cookie (optional) ⬜

- A possible later hardening step; needs a backend change and CSRF protection. No commitment.
- **Source:** `Archive/admin-roadmap.md` AD5.

### B4. Archive the app's integration roadmap ⬜

- `code/frontend/docs/INTEGRATION_ROADMAP.md` stayed in place only because phase 13 was open. Phase 13 is now cancelled, so the file can move to `code/frontend/docs/Archive/` (owner decision D7: "do it"). Its links in `code/frontend/CLAUDE.md` and other docs must be updated in the same change.

No other backend, database, mobile or admin task is missing.

---

## 3. Partly done

### C3. Admin website on a real server 🟡

- **Done:** production build, `check:bundle`, security headers and CSP, Nginx config in `code/admin/deploy/`, deploy section in `code/admin/README.md`, browser tests of the production build.
- **Left:** a server and a host name (owner), build with the API address, copy `dist/`, add the site to the backend's `CORS_ORIGINS`, HTTPS, check the console for CSP messages, roll-back plan.
- **Source:** `Archive/admin-roadmap.md` A10.

### C4. Admin website accessibility 🟡

- **Done:** axe on every page and dialog, keyboard walk of every page, skip link, named tables and dialogs.
- **Left:** one session with a real screen reader (NVDA or VoiceOver).
- **Source:** `Archive/admin-roadmap.md` A10.

### C6. Device checks of the mobile app 🟡

- **Done:** Android emulator (Pixel 8, Expo Go), English and part of Arabic. 882 smoke tests and 69 live tests.
- **Left:**
  - iPhone (owner): DEVICE_CHECKS parts A, R, I, J, D and rows P1–P12.
  - A real Android phone (teammate), DI-20: RTL, keyboards, hardware Back, screen readers, startup, measurements D1–D9.
  - Needs a real device: P10 full trip with GPS. (P11 Share sheet and P12 Wallet pull to refresh passed on the Android emulator, 2026-12-19.)
  - DI-08: iOS check of the logout overlay.
  - DI-05, DI-06, DI-18 (Arabic layout): now also checked on the Android emulator (2026-12-19), so only a real Android phone is left for them.
- **Source:** `code/frontend/docs/DEVICE_CHECKS.md`, `DEFERRED_ISSUES.md`.

---

## 4. Changes to make in `EcoRide x4.docx`

Only the owner edits this file. It was last saved 2026-11-30, so none of the decisions below (all from 2026-12-01 or later) is in it yet. All are ⬜ unless marked.

### From `backend-fixes.md` section 5

1. **Table of tables:** it stops at FR23, NFR06, UC-21; the body goes to FR26, NFR07, UC-26. (F3)
2. **FR11, FR16, NFR02:** say "every 5 seconds". (F4)
3. **FR20 states:** add In Progress → Cancelled (Support force-cancel); On Board → Cancelled (ride force-cancelled); Accepted → Cancelled (ride ended before boarding). (F5, F26)
4. **FR21 exception 2:** the segment is measured on the ride's stored OSRM route; no OSRM call at booking. (F6)
5. **FR03 exception 1:** "already used" means by a pending or approved top-up; a rejected reference can be sent again. (F7)
6. **FR02:** what a suspension does, and the Finance payout for banned users. (F8, F9)
7. **UC-20 step 5:** refund and reversing a forfeit are reversals; "penalty" means suspension or ban. (F10)
8. **FR12, FR19:** the rating reminder is shown by the app. (F11)
9. **FR25, UC-23:** a deleted driver's plate is released. (F12)
10. **NFR03:** give the per-IP limits; say "per rolling 24 hours". (F21, F27)
11. ~~Optional: bilingual push under NFR04. (F13)~~ ❌ No longer applies: no push (F59).
12. **FR25 / UC-07:** add "change password" (current + new). (F51)
13. **UC-21 step 5a:** add "unless the user withdraws the whole available balance". (F52)
14. *(points to the H list below)*
15. **FR23 / UC-20:** the chat opens with the request (pending), so the driver can ask before deciding. Replaces H9 where they differ. (F54)
16. **FR07 / UC-03:** new exception: when no ride passes near both points, show rides going the passenger's way, with the meeting point. (F55)
17. **FR21 / FR17:** rates 0.025 JOD/km electric, 0.050 hybrid (also in the schema's setting table); a fare is never below 0.05 JOD; commission 0.10 JOD by default, never more than 20% of the ride's fares. (F56)
18. **Remove SOS:** delete FR26 and UC-25, the SOS counter and alert in the admin dashboard, and the `sos` ticket category. (F57)
19. **Live settings and the admin website:** "a change reaches every signed-in app at once" in FR21 (and FR17, FR13, FR07). Describe the admin website in FR04: Verification, Finance, Support, Super Admin, Reports (Revenue only for Finance and Super Admin), CSV made in the browser. (F58)
20. **No push (new, 2026-12-19):** UC-11 and the notification parts of NFR02 and NFR04: notifications are shown in the app while it is open (list, banners, live updates); no push when the app is closed. (F59)

### From the app's integration roadmap, Part H

- **H1** (FR06, UC-ER-01, FR25, NFR03): password rule 8–64 characters with a letter and a digit; phone is a Jordanian mobile stored as `+9627XXXXXXXX`.
- **H2** (UC-ER-02): the last-used mode is stored on the server. Optional: show attempts left before the 5-failure lock.
- **H3** (UC-ER-11, NFR04): ~~push on Android only~~ ❌ replaced by item 20 above (no push at all).
- **H4** (UC-ER-11): the Notifications screen lists this session's notifications, newest first; the server keeps no history. A maintenance broadcast shows a home banner until dismissed.
- **H5** (UC-ER-07, FR25): add "log out on all devices"; role switch only for an approved (or suspended) driver.
- **H6** (FR01, FR13, UC-ER-15, UC-ER-18): driver application fields (plate, model, colour, type, seats 2–9, two licences with future expiry dates, insurance, terms; JPEG/PNG/PDF up to 5 MB), renewal and vehicle-change rules; no "vehicle year".
- **H7** (FR14, UC-12, UC-13, UC-22, UC-24, FR18, FR24): ride rules: departure 90 min to 7 days ahead; max 5 stops, each adding at most 15 km; max 4 active rides; driver minimum balance; no overlaps; not after re-verification; free cancellation 12 h or more before, otherwise 1.00 JOD to each accepted passenger.
- **H8** (FR07–FR10, FR15, UC-03, UC-04, UC-14): booking rules: 1.00 JOD deposit; max 3 pending requests per passenger, 8 per ride; ride must leave in 60 min or more; 1 km match radius; request expiry (12 h, or 30 min before departure); cancellation windows and costs; driver's free removal within 10 min.
- **H9** (FR23, FR11): chat rules: 1–1000 characters, kept one month, closes on boarding or when the booking ends. ⚠️ "Opens when the driver accepts" is outdated: use item 15.

### From the database roadmap, Part A (older; may already be in X4) ❓

- Rename section 4.5 to "Class Diagram and Database Schema" and 4.5.2 to "Database Schema Diagram".
- FR05 emission ratios: hybrid 0.65×, electric 0.47× petrol (0.110 and 0.080 against 0.170).
- FR03, FR17, FR13: commission and driver minimum are admin settings; the 1 JOD deposit is fixed.
- UC-11: admin alerts go to the dashboard, not to mobile push.
- Optional: mark the class diagram's derived fields as derived.
- **Figure 22 (class diagram):** drawn before the SOS removal. Redraw it from `documentation/classDiagram.md` (updated 2026-12-19).

`backend-fixes.md` F1 says X4 "already contains" the old list, so most of these are probably done. Checking needs X4 to be opened.

---

## 5. Corrections to other documents

1. ✅ `documentation/classDiagram.md`: done 2026-12-19. SOS removed (`location`, `triggerSOS()`), and added `changePassword`, `changePhone`, `logoutAllDevices` (User), `pendingVehicle` (DriverProfile), `evidence` (SupportTicket), `isActive` and `manageAdmins` (Admin). Figure 22 in X4 can now be redrawn from it.
2. ❓ `code/frontend/docs/INTEGRATION_ROADMAP.md` Part F: phases 2, 3, 5 still say "waiting for approval" and phase 1 mentions an old MySQL problem, but phases 1–8 were approved on 2026-12-13. Owner: which statuses to show?
3. ❓ `code/frontend/docs/DEFERRED_ISSUES.md`: DI-07, DI-27, DI-32 still listed as open, but integration phase 12 says they were closed.
4. ⬜ `code/admin/package.json` `description` still points to `documentation/admin-roadmap.md` (now in `Archive/`). Harmless.
5. ⬜ `code/backend/README.md` (lines 41, 93, 291) and `load/RESULTS.md` (line 17) say WhatsApp "comes in B27". Update with B1.
6. ❓ Root `CLAUDE.md` "Backend status (2026-12-01)" does not mention B30. Cosmetic.

---

## 6. What only the owner can supply

- **Meta developer account and WhatsApp credentials (M7)** → B1
- **A server and a host name** → B2, C3 (Oracle refused the card; another provider is needed)
- **An iPhone, and a teammate's real Android phone** → C6
- **The edits to `EcoRide x4.docx`** → section 4

---

## 7. Optional ideas

Not requirements. Do not start without the owner's decision.

- ⬜ Show or hide the password while typing.
- ⬜ Let the user open a submitted driver document; show the time left before re-verification.
- ⬜ Show a top-up proof back to the user; a transfer time that defaults to now.
- ❓ A map the user can pan inside the ride form (the driver redesign may have changed this).
- ❓ Pending-request counts on the Driver home cards; a Messages tab for the passenger (probably done by the later UI rework).

---

## 8. Done or cancelled

Kept so nobody redoes them.

### Cancelled

- ❌ **C1. Push notifications when the app is closed** (owner, 2026-12-19, decision F59). Notifications reach the user in the app over Socket.io while it is open, as before. Changes made:
  - The backend server now starts without a Firebase key (`code/backend/src/server.js`); with no key it sends no push. The FCM code stays, unused.
  - The app's phase 13 is marked cancelled (`INTEGRATION_ROADMAP.md`); DI-34's push part is void.
  - The READMEs and `.env.example` say the Firebase key is optional.
  - No `google-services.json` or development build is needed.

### Done on 2026-12-19

- ✅ **C5. Admin and phone together (A9).** 17 admin actions proved by automated tests on a real backend, plus two hand passes on the Android emulator (2026-12-18 and 2026-12-19, the second using the admin website itself): top-up approval, force-cancel, maintenance banner, suspension, reinstatement, driver approval, vehicle change rejection, ticket status and resolution, settings change. All passed. Push delivery is not needed (F59). An iPhone was not tested; that gap stays in C6. Source: `Archive/admin-roadmap.md` A9; `code/frontend/docs/DEVICE_CHECKS.md`.
- ✅ **C2.** A user suspended or banned while signed in now sees the reason on the sign-in screen (`src/notifications/useStoppedAccount.ts`; tests U2c, U2d; checked on the emulator).
- ✅ **C7.** The leftover `sos: 'Emergency'` label was removed from the admin website.
- ✅ **D1.** Admin phases A1–A10 approved.
- ✅ **D2.** Rule A-2.8: the confirm button stays enabled and says "A reason is required"; the rule's wording was changed.
- ✅ **D3.** The CSP keeps `style-src 'unsafe-inline'` (Mantine needs it).
- ✅ **D4.** The suspension reason change (= C2).
- ✅ **D5.** No monthly revenue endpoint needed.
- ✅ **D6.** Switching role during a ride asks for confirmation first (tests E1b, E1c).
- ✅ **D7.** The two finished UI plans moved to `code/frontend/docs/Archive/`. (The integration roadmap can follow now: task B4.)

---

## 9. Notes on how this file was made

- **Checked in the code:** the WhatsApp sender, push in the app, deployment files, the suspension message, the SOS removal, the fare constants (F56), the search `nearby` result (F55), the tile proxy (B30), the settings broadcast (F58).
- **`EcoRide x4.docx` was not opened.** What is known comes from its date (2026-11-30) and from the other documents.
- **Last recorded test results (2026-12-18, all passing):** backend 1,304; app 878 smoke and 69 live; admin website 295 component and 152 browser tests.
