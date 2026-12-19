# EcoRide backend: fixes for conflicts, gaps and open decisions

**For the owner to review.** On 2026-12-01 the owner asked for the recommended option on every conflict and gap. Each fix below says what was decided and which phase of [backend-roadmap.md](Archive/backend-roadmap.md) applies it. If you change a fix, change it here and in the roadmap phase it names, before that phase starts.

Sources: `EcoRide x4.docx` (text only, not its pictures), `classDiagram.md`, `code/DataBase/Schema diagram.md`, `database-roadmap.md`, `schema.sql`, `seed.sql`, and the existing code in `code/backend`.

---

## 1. Environment check (2026-12-01)

| Item | Result |
|---|---|
| MySQL 8.0 (`ecoride`, `ecoride_test`) | Working. The existing suite fails in one file, see F2. |
| Docker | 29.10.1, running |
| OSRM | Container `jordan-osrm` on `http://localhost:5000` (`OSRM_URL`). A route Abdali → University of Jordan returned `Ok`, 8.4 km. |
| Nominatim | Container `jordan-nominatim` (4.4) on `http://localhost:8080` (`NOMINATIM_URL`). Search and reverse geocoding work; `/status` is `OK`. |
| Firebase | `firebase-service-account.json` at the project root (`FIREBASE_SERVICE_ACCOUNT_PATH`, git-ignored). A dry-run FCM send succeeded, so the credentials are valid; nothing was delivered. |
| k6 | v2.4.0 at `C:\Program Files\k6\k6.exe`, and on the machine PATH. A terminal opened before the install does not see it; open a new one. |
| GitHub | The repository exists but is not used for now (F19). |
| Meta WhatsApp Cloud API | Not set up yet. Moved to its own late phase, B27 (F25). |

---

## 2. Conflicts between the documents, and broken references

| ID | Problem | Fix | Phase |
|---|---|---|---|
| F1 | `CLAUDE.md`, `database-roadmap.md` and `code/DataBase/README.md` still name `EcoRide_x3.docx`, `Schema diagram.txt` and `documentation/doc-sync-list.md`. The files are now `EcoRide x4.docx` and `Schema diagram.md`, and the sync list is gone (X4 already contains its changes). | Update every reference. | B1 |
| F2 | **The existing test suite is broken.** `tests/phase2.schema.test.js` reads `Schema diagram.txt`, which was renamed, so the whole file fails ("ENOENT"). | Point the test at `Schema diagram.md`. | B1 |
| F3 | X4's "Table of tables" is out of date: it stops at FR23, NFR06 and UC-21, but the body has FR24–FR26, NFR07 and UC-22–UC-26. | The roadmap follows the body. The owner updates the table in X4 (see section 5). | owner |
| F4 | GPS update rate: FR11 and FR16 say "at least every 5 seconds", NFR02 says "at most every 5 seconds". | Read both as "every 5 seconds". The app sends one position every 5 s. The server ignores a position for the same ride that arrives less than 4 s after the last one it accepted. | B18 |
| F5 | FR02 and UC-16 let Support force-cancel a ride in progress "for safety", but the FR20 state table allows Cancelled only from Available or Full, and has no On Board → Cancelled transition. | Allowed. The ride becomes `cancelled` by `support`, even while in progress. Accepted and on-board bookings become `cancelled` by `support`, deposits are refunded, and there is no fare, commission or compensation. It does not count as a late cancellation. Implemented with new repository functions; no schema change. | B24 |
| F6 | FR21 says the planned segment comes "from OSRM", with a fallback of straight line × 1.3 if OSRM is down. The existing search already measures the segment along the ride's stored OSRM route with Turf, so a booking never needs an OSRM call. | `booking.planned_km` is the distance along the ride's stored OSRM route between the pickup and drop-off projections (the search's `segmentKm`). The × 1.3 fallback (`OSRM_FALLBACK_FACTOR`) never runs; the constant stays in `rules.js`. | B15 |

---

## 3. Gaps the documents do not answer (decided: the recommended option)

### Data and money

| ID | Gap | Fix | Phase |
|---|---|---|---|
| F7 | **Schema change (O14).** `uq_wt_cliq_reference` also covers rejected top-ups, and a rejected row can never change again. A user rejected for a wrong amount could not resubmit their real reference, and the money would be stuck. | Drop `uq_wt_cliq_reference`. Add the generated helper `wallet_transaction.live_cliq_reference VARCHAR(50) GENERATED ALWAYS AS (IF(status <> 'rejected', cliq_reference, NULL)) STORED` with `UNIQUE uq_wt_live_cliq_reference`. Same pattern as O4. A reference stays "used" while it is pending or completed. The diagram does not change. | B1 |
| F9 | A banned user cannot request a withdrawal (`requestWithdrawal` needs an active account), but FR02 says Finance pays out their positive balance. | Finance-initiated payout. Finance enters the payout name and CliQ alias. Allowed only when the user is banned, the balance is above 0 and nothing is held. It pays the whole balance and is recorded as a completed `withdrawal` row with `processed_by`, plus an audit row `banned_user_payout`. | B12 |
| F10 | UC-20's "issuing a refund" and "applying a penalty" are not defined. | Support's money tools are reversals, both rows each time, of the `deposit_forfeit`, `compensation` or `fare` rows of the ticket's booking (FR18 and FR22 say Support may reverse). A "penalty" means suspending or banning the user; there are no new fines. Finance can reverse any completed row except a reversal. | B12, B23 |
| F12 | Deleting a driver's account leaves `driver_profile.plate_number` (NOT NULL, UNIQUE) taken, so the same car could never be registered again. | On deletion the plate becomes `DEL-<userId>` and `pending_vehicle` is cleared. The profile photo file is deleted too. Document rows and files stay, because records are kept. | B7 |
| F26 | **New gap found while planning.** When a ride ends, by the driver or by the system, an *accepted* passenger who never boarded has no defined outcome. The state table only covers On Board. | At End Ride and at auto-end, every booking still `accepted` becomes `cancelled` by `system` with reason `RIDE_ENDED_NOT_BOARDED` and its deposit released. There is no compensation, and the passenger can open a ticket. The `autoEndRides` job is changed to do this too. | B19, B26 |
| F38 | Editing a ride's route before any acceptance changes the segment of each pending request that still matches. | Recompute those bookings' `planned_km` from the new route (new repository function, no schema change). Pending requests that no longer match are cancelled (FR24 exception 2). | B14 |

### Accounts and security

| ID | Gap | Fix | Phase |
|---|---|---|---|
| F8 | What a Support account suspension (`user.status='suspended'`) does is not defined. | The user cannot log in (403 `ACCOUNT_SUSPENDED`) and every session ends. Their unstarted rides are cancelled by the system as in O11 (`driver_suspended`, full refunds, no compensation). Their own pending and accepted bookings are cancelled by `system` with reason `ACCOUNT_SUSPENDED` and the deposits released. A ride in progress may finish. Reinstating makes the account `active`. A ban does the same, is permanent (no reinstate), and freezes the wallet. | B24 |
| F20 | Login tokens (there is no refresh-token table). | One JWT access token (HS256): users 30 days (`JWT_USER_SECRET`), admins 8 hours (`JWT_ADMIN_SECRET`). The payload carries `token_version`. Every request re-reads the account and checks `token_version` and the status, so logging out everywhere, a ban, a suspension, a password or phone change, or deactivation takes effect at once. Sockets are disconnected on the same events (F49). | B3, B6 |
| F21 | NFR03 asks for an OTP limit per IP address but gives no number. | 10 OTP-sending requests per IP per 15 minutes. Also 20 login attempts per IP per 15 minutes, for user login and admin login. Over the limit: 429 `RATE_LIMITED`. | B3, B5 |
| F27 | "5 codes per day per phone": is that a calendar day or a rolling day? | A rolling 24 hours. It matches the nightly deletion of codes older than 24 hours. | B4 |
| F28 | How the user gets the OTP after 5 failed logins. | Login answers 423 `LOGIN_LOCKED`. The app then asks for a code (`/auth/otp/resend`, purpose `login_unlock`) and sends it to `/auth/login/unlock`. No code is sent automatically, so the resend limits are not used up. | B5 |
| F29 | Revealing which phone numbers have accounts. | "Forgot password" and "login unlock" code requests always answer 202. A code is sent only if an active account exists. | B5 |
| F23 | Who can open uploaded files ("authorised admin roles", NFR03). | CliQ proofs: Finance only. Driver documents: Verification only. Ticket evidence: Support only. Profile photos: any logged-in user or admin. Super Admin gets none of these. | B7–B23 |
| F40 | Is Super Admin a superuser? | No. Roles are strict, as FR04 lists them: Super Admin manages admins, settings and broadcasts, and sees reports and the audit log. It cannot do Support, Finance or Verification work. | B3 |
| F33 | Who can view the audit log (not stated). | Super Admin only. | B10 |
| F39 | Admins changing their own password (not in X4). | Added: any admin can change their own password and log out everywhere. Without it the first Super Admin could never change the deployment password. | B3 |
| F46 | Reactivating an admin (X4 says only "creates and deactivates"). | Not provided. A deactivated admin needs a new account. | B10 |

### Rides, bookings and drivers

| ID | Gap | Fix | Phase |
|---|---|---|---|
| F11 | FR12 and FR19 say the rating option closes after one reminder, but no column records the reminder. | The app shows the reminder once and remembers it on the device. The backend lists unrated, paid bookings and accepts a rating at any time while the booking is unrated. | B20 |
| F14 | X4 asks for reason codes (FR15 rejections, FR18 driver cancellations, UC-18 verification) but never lists them. | Lists in `src/config/reasonCodes.js`. Driver rejects a request: `PICKUP_TOO_FAR`, `ROUTE_MISMATCH`, `SCHEDULE_CHANGE`, `OTHER`. Driver cancels a ride: `VEHICLE_PROBLEM`, `EMERGENCY`, `SCHEDULE_CHANGE`, `OTHER`; removing a passenger adds `PASSENGER_UNREACHABLE`. Verification rejects: `DOCUMENT_UNREADABLE`, `DOCUMENT_EXPIRED`, `DETAILS_MISMATCH`, `NOT_ELECTRIC_OR_HYBRID`, `INSURANCE_INVALID`, `OTHER`, with a note (required for `OTHER`). Finance rejects a top-up: `REFERENCE_NOT_FOUND`, `AMOUNT_MISMATCH`, `PROOF_UNCLEAR`, `OTHER`, with a note. | B9, B12, B16, B17 |
| F22 | FR14 blocks a ride that overlaps the driver's own accepted bookings. It is silent about overlapping the driver's other rides. | Both are blocked, because the existing `userHasOverlap` covers both. | B14 |
| F24 | How a driver role suspended by the re-verification sweep comes back. | The driver uploads renewed licences (renewal). When Verification approves them and the new re-verification date is today or later, `driver_status` becomes `approved`. | B8, B9 |
| F45 | Verification works per document, but UC-18 talks about items. | Verification acts on a whole item (an application, a renewal or a vehicle change): approve or reject all its pending documents at once. A renewal cannot be submitted while a vehicle change is waiting, and the other way round. That keeps every item unambiguous. | B8, B9 |
| F30 | Upper limit for seat capacity (the schema only says at least 2). | The API accepts 2–9. | B8 |
| F31 | How many intermediate stops a ride may have. | At most 5 per ride. | B14 |
| F35 | Apps need to know before confirming whether a cancellation will cost money. | Read-only "cancellation preview" endpoints for passengers and drivers. | B17 |
| F36 | UC-24 4b says the third late cancellation opens a Support ticket "automatically"; the job runs hourly. | The flag is also checked straight after every late driver action, using the same function as the hourly `flagLateCancellers` job. | B17 |
| F37 | A pending request whose expiry has passed but the job has not processed yet. | Accepting it expires it on the spot and answers 409 `REQUEST_EXPIRED`. | B16 |
| F47 | Privacy of contact details. | Another user's phone number is never returned. The plate number is shown only to passengers whose booking is accepted, on board or completed. | B7, B15 |
| F48 | UC-10 Ride history. | Served by the "mine" lists (`/bookings/mine?status=past`, `/rides/mine?status=past`), which carry the outcome and fare. An empty list means "No ride history available". | B14, B15, B20 |
| F50 | How long a passenger sees the driver's live location (FR11). | From ride start until that passenger is dropped off (or the booking ends). | B18 |
| F51 | Changing the password while signed in (owner, after the B15 review; the X4 text only has "forgot password"). | Added `POST /me/password` with the current and the new password (the password rule of registration). Every older token ends and their sockets close; the answer carries a new token; the device token stays. Limited per IP like login. | B7 (added after B15) |
| F52 | UC-21 (a passenger keeps 1.00 JOD) conflicts with UC-23 (deletion needs an empty wallet): a passenger who topped up could never delete the account (found in B29). | A partial withdrawal still leaves the 1.00 deposit, but a withdrawal of the WHOLE available balance is allowed for anybody. Money held for bookings is never available, so active bookings are safe. Error message tells the user to withdraw the whole available balance. | B11 (changed after B29) |
| F53 | The phone's map cannot show OpenStreetMap tiles: tile.openstreetmap.org refuses an app that cannot send an identifying User-Agent (frontend DI-37, found in integration Phase 6). | The owner chose a **backend tile proxy** (2026-12-13): `GET /api/v1/geo/tiles/{z}/{x}/{y}.png`, public (the map component cannot send the token) and rate-limited per IP (3000 per 15 minutes); the backend fetches from `TILE_UPSTREAM_URL` (OSM by default) with `TILE_USER_AGENT`, keeps each tile 7 days on disk under the upload folder, downloads at most 2 at a time and one per tile; failures are `TILES_UNAVAILABLE` (503). | B30 |
| F54 | The driver wants to talk with a passenger before answering the request (owner, 2026-12-15: the request opens as a chat with Accept / Reject on top). | The chat (FR23) is open while the booking is **`pending`** or `accepted`: `messageRepo.send`, `chatService.list` and the booking serializer (`chatOpen`) use that rule. It still closes on boarding, rejection, expiry, cancellation and completion (409 `CHAT_CLOSED`), and the history stays readable. The passenger can also write while the request waits. | B21 (changed) |
| F55 | A search with no ride passing near both of the passenger's points must still show rides (owner, 2026-12-17: order them by a similar pick-up, then a similar drop-off, then the closest routes, so any place gives a result). | `GET /rides/search` keeps `rides` and `alternativeTimes` and adds **`nearby`**, filled only when `rides` is empty: up to 20 rides of that day (or of the next 7 days when the day has none) whose route goes the passenger's way (the point nearest the pickup comes before the one nearest the drop-off), ordered `pickup` (the route passes within the match radius of the pickup), `dropoff` (of the drop-off), then `route` (the rest), the shorter walk first. Every item has `matchType` and `meetPickup` / `meetDropoff`, the points of the route nearest the passenger's. **The booking rule is unchanged:** a request still needs both points within the match radius, so the app requests a nearby ride at the meeting points, and the driver's route never changes. Rides going the other way are never offered (they cannot carry the passenger). `searchRepo.findOpenRides`, `search.nearbyMatches`, `matchRoute` returns the nearest points. | B15 (changed) |
| F56 | Ride pricing review (owner, 2026-12-17: "fix the problem with pricing"). Checked against the X4 formulas: (1) at the starting rates a short trip rounded to a 0.00 fare (1 km electric = 0.02 before rounding); (2) the flat 0.10 commission was larger than what short rides paid the driver (a 5 km solo electric ride paid 0.10, so the driver kept nothing, and less on shorter rides); (3) the electric rate 0.040 was well above the real energy cost. | **Rates** from December 2026 energy prices: electric **0.025 JOD/km** (about 18 kWh/100 km measured from the wall, EPA figures for common EVs, × about 0.14 JOD/kWh: EMRC EV tariffs 0.108-0.160 at home, about 0.17 at public chargers with the station fee); hybrid stays **0.050** (about 5 L/100 km × JD 1.030 for 90 octane). Changed in `schema.sql` (the starting value); existing rides keep their own rate, and the real `ecoride` database keeps its value until the Super Admin changes it. **Minimum fare 0.05 JOD** (`MIN_FARE_CENTS`): the final fare and both ends of the range shown at booking. **Commission cap:** `commission_per_ride` (0.10) but at most **20% of the fares the ride earned** (`RIDE_FEE_CAP_PERCENT`), rounded down to the cent. The app's route review shows the route's energy cost and the most one passenger riding all of it pays, instead of a "fare for the whole route". | B19, B11 (changed) |
| F57 | Remove SOS (owner, 2026-12-18: "remove SOS from the backend and the requirements"). The mobile app already lost its SOS button and the 911 shortcut. Removed from the backend: `POST /support/sos`, `supportService.triggerSos`, `ticketRepo.recentSos`, the socket event `admin:sos`, the `openSos` counter, the error code `SOS_NOT_AVAILABLE`, the rule `SOS_DEDUP_SEC` (F32 is void), the ticket category `sos` and the ticket `location` column with its two CHECKs (`chk_ticket_location`, `chk_ticket_sos`). The seed's SOS ticket 3 became a high-priority escalated `ride_dispute`. The real `ecoride` database was altered to match on 2026-12-18 (see F58). |
| F58 | Live settings (owner, 2026-12-18: "start with A7", which includes gap G1 of the admin roadmap). A change of a setting reached the phones only at the next sign-in. | After `PUT /admin/settings/{key}` commits, the backend sends the socket event `settings:updated` `{ key }` to the room `users:all` (every connected user). The mobile app (`SettingsProvider`, now built on `useServerData`) reloads `GET /settings/public` on that event, after a socket reconnect and when the app returns to the foreground. Documented in `docs/socket-events.md`; backend test in `b10`, app smoke test `SE` and a live test in `live/realtime.test.ts`. The real `ecoride` database was altered the same day for F57 (column `location`, the two CHECKs and the `sos` enum value dropped; ticket 3 became a `ride_dispute`), with the owner's yes. | admin A7, B10 (changed) |

### Notifications, real time and support

| ID | Gap | Fix | Phase |
|---|---|---|---|
| F13 | Push language (NFR04 needs Arabic and English, and there is no language column). | Every push has the body `"<English> · <Arabic>"`, the title `EcoRide`, and a data payload `{type, ...ids}`, so the app can open its own localised screen. | B6 |
| F15 | UC-11 says a failed push is logged and retried, but there is no table for it. | Retry in memory after 1 s, 5 s and 30 s, then log the failure. An invalid or expired token sets `user.device_token` to NULL (UC-11 5b). The app shows the latest state when it is opened (NFR02). | B6 |
| F49 | Revoking real-time connections. | Whenever `token_version` goes up, the user's or admin's sockets are disconnected. | B6 |
| F32 | UC-25 4b: with no internet, the SOS ticket is created when the connection returns, so the app may send it more than once. | An SOS from the same user for the same booking or ride within 2 minutes returns the existing ticket (200) instead of creating a new one. | B22 |
| F34 | The apps need some admin settings (deposit, driver minimum balance, match radius, rates). | A read-only `GET /api/v1/settings/public` for logged-in users. | B10 |
| F41 | `reverificationSweep` uses the UTC date, but re-verification dates are Jordan dates. A run just after midnight in Amman would act a day late. | Daily jobs run at 03:30 Asia/Amman, when the UTC date equals the Jordan date. `purgeOtp` runs at 02:30, hourly jobs at minute 05, and minute jobs every minute. A job never overlaps its own previous run. | B26 |
| F59 | No push notifications (owner, 2026-12-19: "I don't want a real push notification while the app is closed"). The app's push step (integration Phase 13) needed a Firebase app file and a development build and was never built. | Dropped for the delivered project. Notifications reach the user **in the app, over Socket.io, while it is open** (the bell list, the banners and the live screen updates, unchanged); when the app is opened again it reads the latest state from the server (NFR02). The backend keeps its FCM code, but the server now starts **without** a Firebase key (`FIREBASE_SERVICE_ACCOUNT_PATH` optional, `src/server.js`): with no key it sends no push. The app never registers a device token, so no push is sent even with a key. Phase 13 is cancelled; UC-11 and NFR04 need a change in X4 (section 5, item 20). | after B30 |

---

## 4. Tools, scope and libraries

| ID | Topic | Fix | Phase |
|---|---|---|---|
| F16 | Test doubles. The owner's rule is "no mocks without approval". | **Approved.** Automated tests use fakes for the external services only: a fake OTP sender and a fake push sender that record messages, and a small local fake OSRM/Nominatim server (and a fake WhatsApp Graph server in B27). Each integration has a real smoke check that the owner watches once: `npm run smoke:fcm` (B6), `smoke:maps` (B13), `smoke:whatsapp` (B27). `OTP_TRANSPORT=console` prints codes to the server log and is allowed only when `NODE_ENV=development`; the server refuses to start with it in production. | B2–B27 |
| F25 | WhatsApp is not set up yet. | Until B27, development uses the console OTP sender and tests use the fake. B27 adds the real WhatsApp Cloud API sender. If Meta is still not ready when B26 is approved, ask the owner whether to do B28 and B29 first. Neither depends on B27. | B4, B27 |
| F17 | Deployment (Docker images, Oracle Cloud VM, Nginx with HTTPS, daily backups, UptimeRobot, migrations after the first deployment D7, MySQL 8.4 in production). | Not in this roadmap. It ends with the end-to-end test phase, and a separate deployment roadmap follows. This roadmap provides the health endpoint UptimeRobot will call (B2) and the k6 load test (B28). | — |
| F18 | Libraries, all pinned with `--save-exact`. | Runtime: express 5.3.0, socket.io 4.8.4, jsonwebtoken 9.0.3, zod 4.6.7, multer 2.5.0, node-cron 4.6.0, cors 2.8.6, helmet 8.3.0, express-rate-limit 8.7.5, swagger-ui-express 5.0.1, yaml 2.9.1, firebase-admin 14.5.1, pino 10.4.0, pino-http 11.0.0. Development: socket.io-client 4.8.4, eslint 10.16.0, @eslint/js 10.0.1, globals 17.14.0. Existing: mysql2, dotenv, bcrypt, @turf/turf, jest, supertest. HTTP calls use Node's built-in `fetch`; k6 is a separate program. | per phase |
| F19 | Git and GitHub (NFR05 asks for pull-request review). | The repository exists but is not used for now. The AI never runs git commands and never commits unless the owner asks. | — |
| F42 | firebase-admin 14 only has the modular API: `require('firebase-admin')` has no `credential`. | Use `require('firebase-admin/app')` (`initializeApp`, `cert`) and `require('firebase-admin/messaging')` (`getMessaging`). Real delivery to a phone can only be tested once the Expo app exists, and the app must register its **native FCM token** (`getDevicePushTokenAsync`), not an Expo push token. | B6 |
| F43 | k6 is missing from older terminals. | The roadmap uses `k6` and notes the full path `"C:\Program Files\k6\k6.exe"`. | B28 |

### Defaults written into the roadmap (F44)

- **Responses:** `{ "data": ..., "meta": ... }` on success and `{ "error": { "code", "message", "details" } }` on failure. Messages are in English; the apps translate by `code`.
- **Pagination:** `page` (from 1) and `pageSize` (default 20, at most 100). `meta` is `{page, pageSize, hasMore}`.
- **Formats:** money is a string in JOD with 2 decimals (`"12.50"`), and rates have 3 decimals. Times are ISO-8601 UTC (`...Z`), date-only values are `YYYY-MM-DD`, and coordinates are `{ "lng", "lat" }`.
- **Passwords:** 8–64 characters, with at least one letter and one digit. bcrypt cost 10, as in the seed.
- **Phones:** input as `07XXXXXXXX`, `9627XXXXXXXX`, `009627XXXXXXXX` or `+9627XXXXXXXX`, stored as `+9627XXXXXXXX`.
- **Uploads:** JPEG or PNG, checked by the file's first bytes, at most 5 MB. Driver documents and ticket evidence may also be PDF. Files are stored privately under `UPLOAD_DIR` (default `code/backend/storage`, git-ignored) as `<kind>/<userId>/<random>.<ext>` and served only through authenticated endpoints.
- **Top-ups and withdrawals:** a top-up is 1.00–500.00 JOD and its transfer time is not in the future. A withdrawal is above 0, and the payout name has at least 4 words.
- **Driver application:** `acceptTerms: true` is required (UC-15 step 6) and is not stored.
- **Starting a ride:** the request needs `backgroundLocationGranted: true` (FR16).
- **Arrived:** uses the position the driver's app sends with the request.
- **Live tracking:** held in memory only (FR05).
  - Distances between accepted positions are summed with Turf. Positions with accuracy worse than 50 m are ignored, and moves under 10 m are not counted.
  - The running total is saved to `ride.actual_km`.
  - A gap of more than 5 minutes while a passenger is on board sets that passenger's `km_at_dropoff` to NULL, so they are charged by `planned_km` (O5). A server restart during a ride counts as a gap for everyone on board.
- **Routes and stops:**
  - A stop is refused if it adds more than 15 km compared with the route without it.
  - Coordinates outside Jordan (lng 34.88–39.31, lat 29.18–33.38) are refused.
  - Ride creation answers 503 `ROUTING_UNAVAILABLE` when OSRM is down.
- **Booking requests:** a request needs the ride to depart at least 60 minutes later, as search does.
- **Chat:** messages are sent over REST and delivered over Socket.io.
- **Disputes:** Support sees the booking's chat and the Arrived position as no-show evidence. A driver can report "not paid" only after the passenger has confirmed paying.
- **Maintenance broadcast:** the downtime must start at least 24 hours later.
- **Admin accounts:** the first Super Admin is created with `npm run admin:create-super`.
- **Audit:** every admin state change except approvals needs a reason. A refused admin access is logged as `access_denied` with the method and path.
- **Dashboard badges:** live queue counts, pushed over Socket.io.
- **Driver mode:** allowed when the driver role is approved or suspended.
- **Public profile:** name, photo, both rating averages and the latest 20 reviews.

---

## 5. Changes for the owner to make in X4 (requirements document)

> **2026-12-19:** this list, the frontend integration's Part H (item 14 below) and the older list of the database roadmap are now collected, with their status, in [PENDING_WORK.md](PENDING_WORK.md), section A. This section is kept unchanged as the original record.

1. Update the "Table of tables" (F3).
2. FR11, FR16 and NFR02: say "every 5 seconds" (F4).
3. FR20 Ride states: add "In Progress → Cancelled: Support force-cancels for safety". Booking states: add "On Board → Cancelled: ride force-cancelled by Support", and "Accepted → Cancelled: ride ended while the passenger had not boarded" (F5, F26).
4. FR21 exception 2: the planned segment is measured along the ride's stored OSRM route, so no OSRM call is needed at booking (F6).
5. FR03 exception 1: "already been used" means used by a pending or approved top-up; a rejected top-up's reference can be submitted again (F7).
6. FR02: describe what an account suspension does, and the Finance payout for banned users (F8, F9).
7. UC-20 step 5: "issuing a refund" and "reversing a deposit forfeit or penalty" are reversals; "applying a penalty" means suspension or ban (F10).
8. FR12 and FR19: the reminder is shown by the app (F11).
9. FR25 and UC-23: a deleted driver's plate is released (F12).
10. NFR03: give the per-IP limits (F21) and say "per rolling 24 hours" (F27).
11. Optional: mention bilingual push notifications under NFR04 (F13).
12. FR25 / UC-07: add "change password" (current password + new password) to the profile and settings options (F51).
13. UC-21 step 5a: add "unless the user withdraws the whole available balance", so UC-23 (empty wallet) can be met by a passenger (F52).
14. Frontend integration (2026-12): the changes decided while connecting the Expo app are kept in `code/frontend/docs/INTEGRATION_ROADMAP.md`, Part H (rows H1 and up: the password and phone rules, the last-used mode, iOS push, the notification list). Apply them together with this list.
15. FR23 / UC-20: the chat between the passenger and the driver opens with the request (pending), not only after the acceptance, so the driver can ask before accepting or rejecting (F54).
16. FR07 / UC-03: add a third exception: when no ride passes near both points, the system shows the rides going the passenger's way ordered by a similar pick-up, then a similar drop-off, then the closest routes, each with the point where the passenger meets and leaves the ride; the passenger requests at those points (F55).
17. FR21 and FR17 (F56): FR21: "the starting rates are 0.025 JOD per km (Electric) and 0.050 JOD per km (Hybrid)" (and the same values in the setting table description of the database schema), and add "a fare is never below 0.05 JOD" to the final fare and the range. FR17: "a commission (0.10 JOD by default; the Super Admin can change it), never more than 20% of the fares the ride earned". The worked example stays correct as it is (its rate is illustrative).
18. Remove SOS (F57): delete FR26 and UC-25 (the SOS button, the SOS ticket and the call to 911), the SOS counter and alert in the admin dashboard, and the `sos` ticket category and its location from the database description.
19. Live settings (F58): in FR21 (and where the Super Admin changes a value: FR17, FR13, FR07) add "a change reaches every signed-in app at once, without signing in again". The admin website (FR04) is built: its pages are Verification, Finance (top-ups, withdrawals, transactions), Support (tickets, users, rides), Super Admin (admins, settings, broadcasts, audit log) and Reports for every role, with Revenue for Finance and the Super Admin only; the report CSV export is made in the browser.
20. No push (F59): UC-11 and the notification parts of NFR02 and NFR04: notifications are shown in the app while it is open (a list, banners and live updates); there are no push notifications while the app is closed. Item 11 above (bilingual push) no longer applies.
