# EcoRide backend

The server side of EcoRide: a REST API (`/api/v1`) built with Node.js and Express 5 on top of the MySQL database layer (`src/db`, `src/services`, `src/jobs`), with Socket.io (live tracking, chat, admin alerts), push notifications (FCM), the self-hosted maps (OSRM routing, Nominatim addresses) and a scheduler (node-cron) for the timed rules. The interactive API documentation is served at `/api/docs`.

- **The plan:** `documentation/Archive/backend-roadmap.md`. Read its rules and Part C before changing anything.
- **Owner decisions:** `documentation/backend-fixes.md`.
- **The database:** `code/DataBase/README.md`.

## Setup

Requirements:

- **Node.js 24** and **MySQL 8.0** with the databases `ecoride` and `ecoride_test` and the `ecoride_app` account (see `code/DataBase/README.md`).
- **The two map containers** running (Docker): OSRM for routes at `OSRM_URL` (default `http://localhost:5000`) and Nominatim for addresses at `NOMINATIM_URL` (default `http://localhost:8080`). Check them with `npm run smoke:maps`. The server will not start without both URLs; ride creation, the route preview and address search need the containers.
- **Optional, not needed:** a Firebase service-account file (`FIREBASE_SERVICE_ACCOUNT_PATH`). The project sends no push notifications (F59); without the file the server starts and push is simply off.
- **k6** only for the load test (`load/`).

```
cd code/backend
npm install
```

Settings come from the `.env` file at the **project root**. `.env.example` (also at the root) lists every key; copy it to `.env` and fill in the empty values. Never commit or print `.env`.

| Key | Default | What it does |
|---|---|---|
| `NODE_ENV` | `development` | `development`, `test` or `production` |
| `HOST` | `0.0.0.0` | Listen on every interface, so the Expo app on the same Wi-Fi can reach the server |
| `PORT` | `3000` | |
| `CORS_ORIGINS` | `http://localhost:5173` | Comma-separated browser origins allowed by CORS (the Vite admin dashboard) |
| `TRUST_PROXY` | `0` | `1` behind the Nginx reverse proxy |
| `LOG_LEVEL` | `info` | pino log level |
| `JWT_USER_SECRET`, `JWT_ADMIN_SECRET` | none (required) | Token signing secrets, each at least 32 characters and different from each other. Generate them with `crypto.randomBytes(32).toString('hex')`; never share them |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_TEST_NAME` | `localhost`, `3306`, `ecoride`, `ecoride_test` | The MySQL server and the real and test database names. `DB_NAME=ecoride_test npm start` runs the server on the test database |
| `DB_USER`, `DB_PASSWORD` | none | The MySQL admin account (`root`): only the setup scripts (`create-app-user`, `db:reset`) use it |
| `DB_APP_USER`, `DB_APP_PASSWORD` | `ecoride_app` / none | The least-privileged account the server, the tests and the checks use (no DDL rights) |
| `MYSQL_BIN` | none | Path of the `mysql` client, for the rebuild scripts |
| `OSRM_URL`, `NOMINATIM_URL` | none (required) | The self-hosted routing and address services, without a trailing slash |
| `TILE_UPSTREAM_URL`, `TILE_USER_AGENT` | OpenStreetMap's tile server, `EcoRide-tile-proxy/1.0` | The map tile proxy (F53): where tiles come from (a URL with `{z}`, `{x}`, `{y}`) and the User-Agent sent there. For production add a contact to the User-Agent, as the OSM tile policy asks |
| `FIREBASE_SERVICE_ACCOUNT_PATH` | none (optional: without it push is off, F59) | The Firebase key file for push notifications: absolute, or relative to the project root; the file stays out of git |
| `OTP_TRANSPORT` | `console` | `console` prints one-time codes in the server log (development only; refused in production), `whatsapp` uses the WhatsApp Cloud API (phase B27) |
| `SCHEDULER_ENABLED` | `true` | `false` turns the scheduled jobs off |
| `UPLOAD_DIR` | `code/backend/storage` | Where private files (photos, documents, CliQ proofs, ticket evidence) are kept; absolute, or relative to `code/backend` |

## Commands (from `code/backend`)

| Command | What it does |
|---|---|
| `npm run dev` | Start the API with auto-restart on file changes (`node --watch`) |
| `npm start` | Start the API |
| `npm test` | All Jest tests, one file at a time, against `ecoride_test` (rebuilt first) |
| `npm run test:e2e` | Only the 11 end-to-end user flows in `tests/e2e` (real HTTP, real Socket.io, fake clock, the approved fakes): onboarding, wallet trip, cash dispute, cancellations, no-show, default and recovery, re-verification, moderation, SOS, account deletion, Super Admin. `npm test` runs them with everything else |
| `npm run test:coverage` | The same with coverage; fails below 60% lines, overall or in `src/services` on its own (NFR05) |
| `npm run lint` | ESLint; must show 0 errors |
| `npm run db:reset -- <db> [--seed] [--confirm-drop]`, `npm run db:checks` | Database tools (see `code/DataBase/README.md`). Rebuilding `ecoride` needs `--confirm-drop` and the owner's yes |
| `npm run db:volume`, `npm run db:timing` | Load the document-scale volume data into `ecoride_test` and time the hot queries |
| `npm run load:setup` | Prepare the k6 load test (100 passengers, 20 drivers, 200 rides, tokens, searches) on `ecoride_test`; see `load/RESULTS.md` |
| `NEW_ADMIN_PASSWORD=<password> npm run admin:create-super -- --db <ecoride or ecoride_test> --username <u> --full-name "<name>"` | Create the first Super Admin (the password only ever comes from the environment variable, never from an argument). Refused when an active Super Admin exists |
| `npm run smoke:fcm`, `npm run smoke:maps` | Check the Firebase key (validate-only send) and the OSRM and Nominatim containers |

The server uses the database in `DB_NAME` (`ecoride`). To point it at the test database, set the environment variable `DB_NAME=ecoride_test` before starting it.

## API

- **Interactive docs:** http://localhost:3000/api/docs (the spec as JSON: `/api/openapi.json`; the source: `docs/openapi.yaml`).
- **Health check:** `GET /api/v1/health` returns `{ "data": { "status": "ok", "db": "ok", "time": "..." } }`, or 503 when the database is down.
- **Success:** `{ "data": ... }`. Lists add `"meta": { "page", "pageSize", "hasMore" }`. Use `?page=` (from 1) and `?pageSize=` (1–100, default 20).
- **Errors:** `{ "error": { "code", "message", "details" } }`. The `code` is stable; the apps translate by code. The codes are in `src/lib/errorCodes.js` and in the OpenAPI `ErrorCode` schema.
- **Formats:** money is a string in JOD with 2 decimals (`"12.50"`), times are ISO 8601 in UTC (`...Z`), dates are `YYYY-MM-DD`, and points are `{ "lng", "lat" }`.
- **Real-time events:** `docs/socket-events.md` (from phase B6).

### Authentication and roles

- Send `Authorization: Bearer <token>`. Tokens are HS256 JWTs: **users 30 days, admins 8 hours**, signed with different secrets. There are no refresh tokens: sign in again when a token expires (401 `UNAUTHENTICATED`).
- Every request re-reads the account and compares the token's `token_version`, so logging out everywhere, a password or phone change, a ban, a suspension or an admin deactivation ends all older tokens at once.
- User middleware: `requireUser` (403 `ACCOUNT_NOT_VERIFIED`, `ACCOUNT_SUSPENDED` or `ACCOUNT_BANNED`), `requireDriver()` (403 `DRIVER_NOT_APPROVED`).
- Admin roles: `super_admin`, `support`, `finance`, `verification`. `requireAdmin(...roles)` allows only the listed roles; **Super Admin is not a superuser**. A refused admin request answers 403 and is written to the audit log as `access_denied`.
- Admin endpoints (B3): `POST /admin/auth/login`, `GET /admin/me`, `POST /admin/me/password`, `POST /admin/auth/logout-all`.
- IP limits: login 20 per 15 minutes, OTP-sending requests 10 per 15 minutes (429 `RATE_LIMITED`).

**First Super Admin** (once per deployment; the password comes from the environment, never from an argument):

```
NEW_ADMIN_PASSWORD=<password> npm run admin:create-super -- --db ecoride --username <username> --full-name "<Full Name>"
```

It refuses when an active Super Admin already exists. On PowerShell set the variable first: `$env:NEW_ADMIN_PASSWORD='<password>'`.

### One-time codes (OTP)

- Rules (NFR03): 5 digits, valid 5 minutes, single use, dead after 5 wrong attempts. A phone number can get one code per 60 s, 3 per 15 minutes and 5 per rolling 24 hours (across all purposes). A used code is expired, not deleted, so it still counts; a nightly job deletes codes older than 24 hours.
- `OTP_TRANSPORT=console` (the development default) **prints the code in the server log**, as a line `[OTP] +9627XXXXXXXX register 12345`. Look in the terminal where `npm run dev` runs. The server refuses to start with `console` when `NODE_ENV=production`.
- `OTP_TRANSPORT=whatsapp` (real WhatsApp messages) is added in phase B27 and is refused until then.

### Real time and push notifications

- **Socket.io** runs on the same port, path `/socket.io`. Clients connect with `auth: { token }` (the same JWT as REST). Events, rooms and payloads are in `docs/socket-events.md`.
- **Push:** every user notification goes out twice: a socket event `notification` and, when the user registered a device token, an FCM push with the body `"<English> · <Arabic>"`. Failed pushes are retried after 1 s, 5 s and 30 s; a token FCM calls invalid is cleared. The text for each type is in `src/notifications/catalog.js`.
- **Firebase:** put the service-account JSON path in `FIREBASE_SERVICE_ACCOUNT_PATH` (absolute, or relative to the project root; the file stays out of git). Optional since F59 (2026-12-19: no push in the delivered project): without it the server starts and sends no push. Check it with `npm run smoke:fcm`, which runs a validate-only send (nothing is delivered).
- **The apps must register the native FCM token** (`getDevicePushTokenAsync()` in `expo-notifications`), not an Expo push token.
- **Code rule:** services return `notifications`; controllers call `req.deps.notifier.dispatch(items)` after the transaction commits and do not wait for it.

### Uploads and private files

- Uploads are `multipart/form-data`. The type is decided by the file's **first bytes** (JPEG, PNG, or PDF where a route allows it), never by its name; at most 5 MB per file. Wrong type: 415 `UNSUPPORTED_FILE_TYPE`; too large: 413 `FILE_TOO_LARGE`; missing: 422 `FILE_REQUIRED`.
- Files are stored under `UPLOAD_DIR` (default `code/backend/storage`, git-ignored; absolute, or relative to `code/backend`) as `<kind>/<userId>/<random>.<ext>`. They are **never public**: the apps load them through authenticated endpoints, for example `GET /api/v1/users/<id>/photo` with the `Authorization` header.
- Services save the files only after validation passes, and remove them again if the database change fails.

### Profile and account (phase B7)

- `GET /me`, `PATCH /me` (name), `PUT /me/photo`, `DELETE /me/photo`, `PATCH /me/mode`, `PUT /me/device-token`, `DELETE /me/device-token`.
- Other people: `GET /users/<id>/profile` (name, photo, ratings, latest 20 reviews, the vehicle of an approved driver; **never the phone number**) and `GET /users/<id>/photo`.
- Password change while signed in (F51): `POST /me/password` `{ currentPassword, newPassword }`. Every older session ends (their sockets close) and the answer carries a new token; limited per IP like login. A forgotten password uses `/auth/password/forgot`.
- Phone change: `POST /me/phone/otp` (password, sends a code to the NEW number), then `POST /me/phone` (code). Every older session ends and the answer carries a new token.
- Account deletion: `POST /me/deletion/otp` (password), then `DELETE /me` with the code. Blocked by live bookings or active rides, a negative balance, or money in the wallet. Personal data is removed, records stay anonymised, a driver's plate is released and the phone can register again.
- A phone number gets one code per 60 seconds across all purposes, so registering a number again within a minute of deleting an account on it answers 429 `OTP_RESEND_TOO_SOON`.

### Driver onboarding (phase B8)

- `GET /driver/profile` shows the application, the vehicle, a vehicle change waiting for review, the re-verification date, the latest 20 documents with their review result, and `pendingItem`: what waits for the Verification admin (`application`, `renewal` or `vehicle_change`).
- `POST /driver/application`, `POST /driver/renewal` and `POST /driver/vehicle-change` are multipart forms (licences and insurance may be JPEG, PNG or PDF). Each answers `201` with the new profile and alerts the Verification admins over Socket.io (`admin:verification_item`).
- A renewal and a vehicle change can never wait at the same time. While a vehicle change waits, the old vehicle stays registered and no rides can be created.
- A rejected applicant applies again with the same `POST /driver/application`. A suspended driver gets the role back by sending a renewal that the Verification admin approves (phase B9).

### Driver verification, admin side (phase B9)

- Only the `verification` role (`GET /admin/verification/items`, `GET /admin/verification/items/<driverId>`, `GET /admin/documents/<id>/file`, `POST .../approve`, `POST .../reject`). Every other role, the Super Admin included, gets 403 and an `access_denied` audit row.
- The queue has one entry per driver, the one waiting longest first. A decision covers the **whole item** (an application, a renewal or a vehicle change): all its pending documents are approved or rejected together, in one transaction with the audit row. The driver is notified (push + socket) after it commits.
- Approving an application sets the re-verification date to the earlier licence expiry. Approving a renewal recalculates it, and brings a suspended driver back if the new date is today or later. Approving a vehicle change replaces the vehicle (409 `PLATE_ALREADY_REGISTERED` if the plate was taken meanwhile).
- Rejection reason codes: `DOCUMENT_UNREADABLE`, `DOCUMENT_EXPIRED`, `DETAILS_MISMATCH`, `NOT_ELECTRIC_OR_HYBRID`, `INSURANCE_INVALID`, `OTHER` (a note is required for `OTHER`). Stored as `CODE: note`.

### Super Admin (phase B10)

- Only the `super_admin` role: `GET/POST /admin/admins`, `POST /admin/admins/<id>/deactivate`, `GET /admin/settings`, `PUT /admin/settings/<key>`, `GET /admin/audit-log`, `POST /admin/broadcasts`. Other roles get 403 (and an `access_denied` audit row).
- **Admin accounts:** a deactivated admin is signed out at once, their sockets close, and they cannot be reactivated (create a new account). You cannot deactivate yourself.
- **Settings:** the 8 values with their rules (rates and emission factors above 0 with up to 3 decimals; commission and driver minimum balance 0 or more with up to 2; match radius above 0, below 100). Every change is audited with the old and new value and a reason. Rides already created keep their own copy of the rate. Apps read `GET /settings/public` (deposit, driver minimum balance, match radius, rates, commission).
- **Audit log:** newest first, filter by admin, action, target and time. It is append-only (no update or delete routes, and database triggers).
- **Maintenance broadcast:** the downtime must start at least 24 hours ahead. Every connected user gets a `notification` socket event (room `users:all`) and every active user with a device token gets a push; invalid tokens are cleared.

### Wallet, user side (phase B11)

- `GET /wallet` (balance, held, available, withdrawable, `canOfferRides`, `canRequestRides`), `GET /wallet/transactions` (the ledger, newest first), `POST /wallet/topups` (multipart: amount 1.00 to 500.00, CliQ reference, transfer time, a JPEG or PNG screenshot) and `POST /wallet/withdrawals` (amount, the full legal name with four names, the CliQ alias).
- A top-up or withdrawal request is **pending**: the balance does not change until the Finance admin decides (phase B12). Finance is alerted over Socket.io (`admin:topup_submitted`, `admin:withdrawal_requested`).
- A CliQ reference that is pending or approved cannot be sent again (409 `CLIQ_REFERENCE_USED`); a rejected one can.
- Withdrawals: a partial withdrawal by a passenger must leave 1.00 JOD in the wallet (422 `MIN_BALANCE_MUST_REMAIN`), but withdrawing the whole available balance is allowed, so the wallet can be emptied and the account deleted (F52); an approved driver may take everything available, and gets `warning: "BELOW_DRIVER_MINIMUM"` when what is left is under the driver minimum (they cannot create new rides until they top up). The amount is held at once, and two requests at the same time can never hold more than the balance allows.

### Finance admin (phase B12)

- Only the `finance` role (every other role, the Super Admin included, gets 403 and an `access_denied` audit row). Routes under `/admin/finance`: `topups` (queue, `/<id>/proof`, `/<id>/approve`, `/<id>/reject`), `withdrawals` (queue, `/<id>/complete`, `/<id>/reject`, `/<id>/transfer-failed`), `transactions` (ledger search, `/<id>/reverse`) and `users/<id>/payout`.
- **Approving a top-up** runs in one transaction: the balance goes up; a negative balance is settled first (the drivers of the user's defaulted bookings are paid, oldest first); then the user's unpaid wallet bookings are paid, oldest first, until the balance runs out. The user, the paid drivers and the passengers are notified after the commit.
- **Rejecting** a top-up needs a reason code (`REFERENCE_NOT_FOUND`, `AMOUNT_MISMATCH`, `PROOF_UNCLEAR`, `OTHER` with a note), stored as `CODE: note`. The user may send the same reference again.
- **Withdrawals:** complete (the CliQ transfer was sent), reject (the hold is released), or log a failed transfer (only an audit entry; the money stays held while Finance retries).
- **Reversals** add a new row with the opposite amount and keep the original. A row can be reversed once, only if it is completed and not itself a reversal. A reversal can leave a balance negative.
- **Banned users:** the ban freezes the wallet, so Finance pays out the whole positive balance with `POST /admin/finance/users/<id>/payout`, recorded as a completed withdrawal. Allowed only for a banned user with nothing held.
- Every decision is written to the audit log in the same transaction as the money movement.

### Maps (phase B13)

- The backend talks to **self-hosted OSRM** (routes, distance, duration) and **Nominatim** (address search, reverse geocoding) over HTTP, through `src/integrations/osrm.js` and `nominatim.js`. Both URLs are required in `.env`: `OSRM_URL` (default setup `http://localhost:5000`) and `NOMINATIM_URL` (`http://localhost:8080`). The containers are `jordan-osrm` and `jordan-nominatim`; start them with `docker start jordan-osrm jordan-nominatim`.
- `npm run smoke:maps` checks the **real** containers (a route, a stop, English and Arabic search, reverse geocoding). Run it when OSRM or Nominatim is in doubt.
- The seeded rides' routes are real OSRM road geometry. `node scripts/rebuild-seed-routes.js` asks the real OSRM for each seeded ride's route through its start, stops and end (print only); `--write` puts the routes and `est_duration_min` into `seed.sql`. It keeps the seeded points exactly. If the routes change, `actual_km`, `planned_km`, the km readings, the fares and the balances must be measured again along the new lines (the seed tests check that they agree).
- Endpoints for the apps (signed-in users): `GET /geo/search?q=&lang=`, `GET /geo/reverse?lng=&lat=&lang=`, `POST /geo/route` (2 to 7 points). Coordinates must be inside Jordan (422 `OUTSIDE_JORDAN`), because OSRM snaps any point to the nearest road, however far. No route: 422 `NO_ROUTE`. A service that is down or slow (5 s limit): 503 `ROUTING_UNAVAILABLE` or `GEOCODING_UNAVAILABLE`.
- Nominatim's web server answers `406 Not Acceptable` when a request sends `Accept: application/json`, so the client sends no Accept header (the `format=jsonv2` parameter selects JSON).

### Rides (phase B14)

- `POST /rides` (offer a ride), `GET /rides/mine?status=upcoming|past|all`, `GET /rides/<id>`, `PATCH /rides/<id>` (edit).
- **Creating:** the route, distance and duration come from OSRM through the start, the stops (in the order given, at most 5) and the end. A stop that adds more than 15 km is refused. The rate per km and the vehicle type are copied at that moment. Rules: departure 90 minutes to 7 days ahead (both included), seats 1 to capacity minus one, at most 4 active rides, available balance at least the driver minimum (5.00), no overlap with the driver's own rides or accepted bookings, no departure after the re-verification date, and no ride while a vehicle change waits for review.
- **Editing:** before any acceptance everything can change (the route is recalculated when a place changes); pending requests that no longer match the new route are cancelled with their hold released, the others get a new planned distance, and all are notified. After the first acceptance only `seats` can change, and only upwards.
- **Reading:** the driver sees the full ride with the booking counts; anyone else sees the public view (driver, vehicle, no counts, no GPS distance, no cancel details) of an open ride or of a ride they have a booking on.
- Coordinates in answers are rounded to 6 decimals (about 0.1 m): MySQL returns `31.95` as `31.949999999999996` after storing it in a POINT.

### Search and booking requests (phase B15)

- `GET /rides/search?pickupLng&pickupLat&dropoffLng&dropoffLat&date=YYYY-MM-DD`, `POST /bookings`, `GET /bookings/mine?status=active|past|all`, `GET /bookings/<id>`, `POST /bookings/<id>/cancel`, `PATCH /bookings/<id>/payment-method`.
- **Search:** `date` is a Jordan calendar date from today to 7 days ahead (otherwise 422 `DATE_OUT_OF_RANGE`). Rides must pass within the match radius of both points in the right order and leave at least 60 minutes from now; the user's own rides are left out. Each result has the fare range for the passenger's own segment. When nothing matches that day, `alternativeTimes` lists up to 5 later rides. `/rides/search` is registered before `/rides/:id`.
- **The wider search (F55):** when no ride passes near both points that day, `nearby` lists up to 20 rides going the passenger's way (that day, or the next 7 days when the day has none): first those whose route passes near the pickup (`matchType` `pickup`), then near the drop-off (`dropoff`), then the closest other routes (`route`), the shorter walk first. Rides going the other way are never offered. Each search item has `meetPickup` and `meetDropoff`, the points of the route nearest the passenger's; a nearby ride is requested at those points, because `POST /bookings` still needs both points within the match radius (unchanged).
- **Request:** one transaction that locks the ride first (lock order ride, booking, user). Checks in order: available, not own, 60 minutes ahead, no live booking on it, route match (planned km is never below 0.01, no OSRM call), 3 pending per passenger, 8 per ride, no overlap, wallet not negative, 1.00 JOD held. Two parallel requests by one passenger give one 201 and one 409.
- **Booking view:** the same shape for the passenger and the driver (the driver also gets `passenger`). `expiresAt` is only set while pending; the plate number is shown only for accepted, on-board and completed bookings; `chatOpen` is true while pending or accepted (F54).
- **Cancelling:** only a pending request here (the hold is released, the driver is notified); other states are 409 `CANNOT_CANCEL` until the cancellation phase.
- **Payment method:** can change until the fare is paid (409 `PAYMENT_METHOD_LOCKED` after).

### Driver request management (phase B16)

- `GET /rides/<id>/requests` (pending, oldest first), `GET /rides/<id>/bookings?status=`, `POST /bookings/<id>/accept`, `POST /bookings/<id>/reject` `{ reasonCode }`. All need an approved driver; a ride or booking of another driver is 404. The driver's view of a booking is the passenger's view plus `passenger` (name, photo, rating as a passenger).
- **Accept:** takes a seat in conditional statements, keeps the passenger's hold as the deposit, opens the chat. The last seat makes the ride `full` and rejects the other pending requests with `RIDE_FULL`; the passenger's overlapping pending requests on other rides are cancelled (`OVERLAP_ACCEPTED`). Two parallel accepts for one seat give one 200 and one 409 `RIDE_FULL`. A request past its time (12 hours, or 30 minutes before departure) is expired on the spot: 409 `REQUEST_EXPIRED`, hold released, passenger told.
- **Reject:** reason codes `PICKUP_TOO_FAR`, `ROUTE_MISMATCH`, `SCHEDULE_CHANGE`, `OTHER`; the hold is released.
- `retryOnDeadlock` (in `db/tx.js`) runs a whole accept or booking request once more if MySQL aborts it as a deadlock victim (error 1213). I could not provoke a real deadlock in the tests, so the retry itself is covered by a unit test only.

### Cancellations (phase B17)

- Passenger: `GET /bookings/<id>/cancellation-preview`, `POST /bookings/<id>/cancel`. Driver: `POST /bookings/<id>/remove` `{ reasonCode }`, `GET /rides/<id>/cancellation-preview`, `POST /rides/<id>/cancel` `{ reasonCode }`.
- **Free windows** (`services/cancellationRules.js`, every bound inclusive): a passenger cancelling an accepted booking, within 15 minutes of the acceptance while the ride is still 60 minutes or more away, or at least 9 hours before departure. A driver removing a passenger, within 10 minutes of the acceptance. A driver cancelling a ride, at least 12 hours before departure.
- **Money:** free means the deposit is released. A late passenger cancellation forfeits the deposit to the driver (`deposit_forfeit`, `DEPOSIT_RECEIVED` to the driver). A late driver removal or ride cancellation pays each accepted passenger 1.00 JOD compensation FROM the driver (`compensation`; the driver's wallet may go negative) and releases the deposit. A pending request never gets compensation.
- A late action by the driver runs `flagDriverIfNeeded` (extracted from the hourly `flagLateCancellers` job) in the same transaction: the third late cancellation in 30 days opens a `system_review` ticket at once and alerts Support (`admin:flag`).
- Everything locks the ride first (ride, booking, user) and is run again once on a MySQL deadlock. A booking that is on board or ended cannot be cancelled (409 `CANNOT_CANCEL`); a ride that started or ended is 409 `RIDE_ALREADY_STARTED`.

### Starting a ride and live tracking (phase B18)

- `POST /rides/<id>/start` `{ backgroundLocationGranted: true }` and `GET /rides/<id>/location`; the position itself travels over Socket.io: the driver's app sends `location:update` every 5 seconds, the people on the ride get `ride:location` in the room `ride:<id>` (see `docs/socket-events.md`).
- **Start:** the driver of the ride, from 15 minutes before to 30 minutes after departure (both included), with at least one accepted passenger, and only if the app confirms the background location permission. Every accepted passenger gets `RIDE_STARTED`.
- **Tracker (`src/sockets/tracker.js`, `deps.tracker`):** keeps in memory the last position, the distance driven and the passengers with a GPS gap. Positions are NOT stored (FR05); only the running distance is saved in `ride.actual_km`. A fix less than 4 s after the previous one is ignored, so is one with accuracy above 50 m. A move under 10 m adds nothing (the reference point stays, so a slow crawl still adds up). No fix for more than 5 minutes puts everyone on board in the gap (F44). After a server restart the state is rebuilt from `actual_km` and every passenger on board counts as a gap. One ride's fixes are handled one at a time, and a fix that would mean more than 200 km/h since the last counted point is a GPS glitch (`IMPLAUSIBLE_JUMP`): it adds nothing and is not shown.
- `GET /rides/<id>/location` is for the driver and passengers who are accepted or on board (F50); 404 `NO_LOCATION_YET` before the first fix or after a restart.
- `server.js` now attaches the sockets with the app's finished deps (`app.locals.deps`), which include the tracker.

### Passenger progress and ending the ride (phase B19)

- Driver endpoints: `POST /bookings/<id>/arrived` `{ lng, lat }`, `/on-board`, `/no-show`, `/drop-off`, and `POST /rides/<id>/end`. All of them need the ride to be in progress and lock the ride first. A driver suspended during the ride may still finish it, so they use `requireDriver({ allowSuspended: true })`.
- **Arrived:** the driver's position must be within 150 m of the pickup point (`details.distanceM` otherwise). **On board:** needs the arrival; saves the tracker's km as `km_at_pickup`; the chat closes because the booking is no longer `accepted`. **No-show:** at least 10 minutes after the arrival; the deposit goes to the driver and the passenger can dispute for 48 hours.
- **Pricing (FR21, FR17, F56):** a passenger's fare is their equal share of each leg (leg km × the ride's rate, split among everyone in the car, the driver included), rounded to the nearest 0.05 JOD, **never below 0.05** (`MIN_FARE_CENTS`) and never above the maximum quoted at booking (half the planned segment's cost, also at least 0.05). The commission is the `commission_per_ride` setting (0.10) but **never more than 20% of the fares the ride earned** (`RIDE_FEE_CAP_PERCENT`, rounded down to the cent; nothing when under a cent). Starting rates: electric 0.025 JOD/km, hybrid 0.050 JOD/km (energy cost, December 2026; see `code/DataBase/schema.sql`). A ride keeps the rate it was created with.
- **Drop-off:** the fare is final from here (FR21): the legs known so far, riders still on board assumed to ride up to this point, capped. A GPS gap on the passenger's trip (no fix for over 5 minutes, or a server restart while they were on board) means no km reading: they are charged by the planned distance and Support gets a `GPS_FALLBACK` note. Wallet fares are charged at once (`paid: true`), or stay unpaid with the hold when the balance is too low (the passenger is asked to top up). Cash waits for the confirmations of phase B20.
- **End:** passengers with a gap are dropped off first by the planned distance, the others at the distance driven (`actual_km`); fares and the commission are charged once; accepted passengers who never boarded are cancelled by the system and their deposit is released (F26, `BOOKING_CANCELLED_NOT_BOARDED`). If no fix was ever received, the route length is used (O5).
- The tracker's gap flags are only *peeked* at inside the transaction and cleared after the commit (`peekGap`/`clearGap`), so a transaction that is rolled back or run again after a deadlock does not lose them.

### Payment after the trip, ratings, history (phase B20)

- `POST /bookings/<id>/pay` (passenger), `POST /bookings/<id>/cash/confirm` (passenger or driver), `POST /bookings/<id>/cash/report-unpaid` (driver), `POST /bookings/<id>/rating` (passenger or driver), `GET /ratings/pending`.
- **Pay later:** a wallet fare left unpaid because the balance was too low is paid by the passenger after a top-up (422 `INSUFFICIENT_BALANCE` while it still cannot be covered; approving a top-up also pays unpaid wallet bookings, oldest first, as before).
- **Cash:** the passenger and the driver each confirm; both together make the booking paid and release the deposit. If both confirm at the same moment it is still paid once. The driver can report non-payment only after the passenger confirmed: the payment becomes `disputed`, a `cash_dispute` ticket is opened, the deposit stays held and Support is alerted (`admin:ticket`).
- **Ratings:** once, after the trip is paid, never edited. A review is up to 500 characters, counted as characters (an emoji is one), and an empty review is stored as null. `GET /ratings/pending` lists the paid trips the user has not rated, as passenger and as driver.
- **History (UC-10, F48):** no new endpoint. `GET /bookings/mine?status=past` carries the outcome, the fare, the payment status and both ratings; `GET /rides/mine?status=past` now also carries `completedBookings` and `fareTotal`. An empty list is the "No ride history available" case.

### Chat (phase B21)

- `GET /bookings/<id>/messages?after=&limit=` and `POST /bookings/<id>/messages` `{ body }`. Only the booking's passenger and its ride's driver (anyone else: 404). The chat is open while the booking is `pending` or `accepted` (F54: the driver can ask before answering a request); it closes by itself when the passenger boards or the booking ends (409 `CHAT_CLOSED`), and the history can still be read (`meta.chatOpen`).
- A message is trimmed and has 1 to 1000 characters, counted as characters (an emoji is one): empty is 422 `VALIDATION_FAILED`, too long is 422 `MESSAGE_TOO_LONG` (`details: { max, length }`).
- After the commit both people's rooms get the socket event `chat:message`; the **other** person also gets a push `CHAT_MESSAGE` with the sender's name and the first 60 characters. It is the one notification type that is not bilingual (`single: true` in the catalog): it is the sender's own words, shown once.
- Messages are deleted after one month by the purge job (wired in B26).

### Support requests, user side (phase B22)

- `POST /support/tickets` (JSON, or multipart with an `evidence` file: JPEG, PNG or PDF up to 5 MB), `GET /support/tickets/mine`, `GET /support/tickets/<id>` (the SOS button was removed, F57). The ticket id is the reference number the user sees; the Support admin's work on tickets is phase B23.
- **Tickets:** categories `ride_dispute`, `payment_issue`, `cash_dispute`, `no_show_dispute`, `account_problem`; the description is required (1 to 5000 characters). A `bookingId` must be the user's own booking (as its passenger or its ride's driver) and a `rideId` a ride the user drove or booked, otherwise 404 (the same answer as a missing one). `cash_dispute` and `no_show_dispute` need a booking. A no-show is disputed only by the passenger, only for a booking that was marked as a no-show, within 48 hours of it (`ticketRepo.noShowDisputeAllowed`). The user gets `TICKET_RECEIVED`, Support gets `admin:ticket`.

### Support admin: tickets and disputes (phase B23)

- All need the Support role (`requireAdmin('support')`; another role gets 403 and the refusal is audited). Queue: `GET /admin/support/tickets` (`status`, `category`, `priority`, paging; high priority first, then oldest; `decideBy` = created + 3 days on cash and no-show disputes). A ticket: `GET /admin/support/tickets/<id>` (user, booking in the driver's view, ride, SOS location, the booking's ledger rows, the chat if not purged yet, and `noShowEvidence` with the arrival position and its distance from the pickup point) and `/evidence` (the user's file). Changes: `POST /admin/support/tickets/<id>/status|merge|resolve`.
- **Cash decision** `POST /admin/support/bookings/<id>/cash-decision` `{ outcome: paid | defaulted, reason }` on a `disputed` payment (D11): `paid` releases the deposit; `defaulted` gives it to the driver and makes the rest a debt for the next top-up (`BOOKING_DEFAULTED` to the passenger, `DEPOSIT_RECEIVED` to the driver). The booking's open cash-dispute tickets are resolved with the same text. Two admins at once: one wins, the other gets `NOT_DISPUTED`.
- **Reversals** `.../reverse-no-show`, `.../reverse-compensation`, `.../refund-fare` `{ reason }`: every completed, not yet reversed ledger row of that kind for the booking gets a reversal row (`walletRepo.rowsForBooking` + `walletRepo.reverse`). No holds are touched and a balance may go negative. Nothing left to reverse is `NOTHING_TO_REVERSE`.
- Every change is one transaction with its audit row (`set_ticket_status`, `merge_ticket`, `resolve_ticket`, `decide_cash_dispute`, `reverse_no_show_forfeit`, `reverse_compensation`, `refund_fare`); the people concerned are told after the commit. Resolving a `system_review` ticket is how Support clears a driver's late-cancellation flag.

### Support admin: users and force-cancel (phase B24)

- All need the Support role. Read: `GET /admin/users?q=&status=&isDriver=` (name, phone in any accepted format, or id; deleted users only with `status=deleted`; `isDriver` means "has a driver profile"), `GET /admin/users/<id>` (the user's file: profile, driver role, the latest 20 bookings, rides and ledger rows, open tickets, flags), `GET /admin/rides/<id>` (the ride and all its bookings).
- **Suspend / ban** `POST /admin/users/<id>/suspend|ban` `{ reason }` (suspend from `active`; ban from `active` or `suspended`; a ban is permanent): every session ends and the sockets close; a driver's unstarted rides are cancelled by the system with full refunds (a ride in progress may finish); the user's own pending and accepted bookings are cancelled and the deposits released (a booking on board is left alone); the drivers of cancelled accepted bookings are told. The ban freezes the wallet by status alone, and Finance pays it out once nothing is held (F9). **Reinstate** `POST /admin/users/<id>/reinstate` only from `suspended` (`BAN_IS_PERMANENT` for a ban); the driver role is not touched.
- **Force-cancel** `POST /admin/rides/<id>/force-cancel` `{ reason }`: any ride that has not ended, one in progress included. Cancelled by `support`; every pending, accepted and on-board booking is cancelled and refunded; no fare, no commission, no compensation, and it is not a late cancellation by the driver. A ride in progress stops being tracked.
- **Locks:** a suspension takes its locks in the project's order (driver profile, then the rides involved in id order, then the user, then the bookings) and is run once more if MySQL aborts it as a deadlock victim. Every change is one transaction with its audit row (`suspend_user`, `ban_user`, `reinstate_user`, `force_cancel_ride`).

### Reports and dashboard counters (phase B25)

- `GET /admin/reports/revenue` (Finance and Super Admin only), `.../active-users`, `.../completed-rides`, `.../carbon` (every admin), all with `from` and `to` as Jordan dates (the whole last day is included; `from` after `to` is 422 `INVALID_RANGE`), and `GET /admin/dashboard/counts` (every admin). `noData` is true when the range has nothing in it.
- **Revenue** is the commission charged in the range minus the commission reversals made in the range: a correction counts in the period where it was made, an earlier period is never rewritten. **Active users** are the users who completed a ride (as passenger or driver) in the 12 months before the end of the range (O2). **Carbon** uses the emission factors in force when the report runs and lists the first 100 rides (the totals count all of them).
- **Counters:** drivers with documents to review, pending top-ups (and those past the 4-hour target, the same moment Finance's queue marks them overdue), pending withdrawals, open tickets (open, on hold, escalated) and among them cash/no-show disputes (`services/countsService.js`).
- **`admin:counts`:** the notifier pushes the counters to every admin whenever something may have changed: any alert to admins (a top-up, a withdrawal, a driver application, a ticket) and the admin decisions that shrink a queue (`notifier.countsChanged()`, called by the Finance, Verification and Support controllers). It is a trailing debounce of 1 second: a burst of changes gives one event, computed at its end. The scheduler (B26) calls `countsChanged()` after its jobs.

### Scheduler (phase B26)

- `src/jobs/scheduler.js` registers the 10 jobs of `src/jobs/index.js` with node-cron in the Asia/Amman time zone: **minute** (`* * * * *`: `expireRequests`, `expireRides`, `autoEndRides`, `rideReminders`), **hour** (`5 * * * *`: `defaultUnpaid`, `autoPaidCash`, `flagLateCancellers`), **day** (`30 3 * * *`: `reverificationSweep`, `purgeChat`) and **night** (`30 2 * * *`: `purgeOtp`). 03:30 Jordan time is 00:30 UTC, so on the day jobs the UTC date is the Jordan date (F41).
- `server.js` starts it after the server is listening and stops it on shutdown. `SCHEDULER_ENABLED=false` in `.env` turns it off (default `true`).
- **`runJob(name)`** reads the clock once, runs the job, turns its result into notifications (`src/jobs/notifications.js`, which reads the database for the passenger ids a result does not carry), sends them without waiting, tells the dashboard (`notifier.countsChanged()`) when a queue may have changed, and logs `{ job, affected, ms }`. A job that is still running is skipped, never run twice at once. `rideReminders` gets `now` at the start of the minute, so a run that fires a few seconds late leaves no gap between reminder windows. A job that throws is logged and the server carries on; a notification that cannot be sent never fails a job.
- **F26:** when the system ends a ride (`autoEndRides`), accepted passengers who never boarded are cancelled (`RIDE_ENDED_NOT_BOARDED`) and their deposit is released, as when the driver ends it.
- To try it: `DB_NAME=ecoride_test npm start` and read the log; the minute jobs print `job finished` once per minute. The jobs act on every due row of the database they run on, so use `ecoride_test` unless you mean it.

### Connecting the apps

- **Expo app (passengers and drivers):**
  - REST base URL `http://<your computer's LAN IP>:3000/api/v1` (the phone and the computer on the same Wi-Fi; the server listens on every interface). Native requests send no `Origin`, so CORS does not apply to them.
  - Sign in with `POST /auth/login` and send the token as `Authorization: Bearer <token>` on every request (30 days; `token_version` ends it at once on a password change, a ban or "log out everywhere").
  - **Live updates:** connect Socket.io to `http://<LAN IP>:3000` (path `/socket.io`) with `auth: { token }`; the driver app sends `location:update` every 5 seconds during a ride, passengers join the ride room with `ride:join`. Every event, payload and notification type is in `docs/socket-events.md`. Rooms are not restored after a reconnect: send `ride:join` again and reload the state over REST.
  - **Push:** register the **native FCM token** (`getDevicePushTokenAsync()` from `expo-notifications`, NOT an Expo push token) with `PUT /me/device-token`, and clear it with `DELETE /me/device-token` on logout. Push bodies are "English · Arabic"; the app can also open its own localised screen from the `data` payload (`type` plus the params).
  - Photos, documents and proofs are private: fetch them with the `Authorization` header (an image component needs a header-capable loader), never a bare URL.
- **Vite admin dashboard:**
  - REST base URL `http://localhost:3000/api/v1`, served from an origin listed in `CORS_ORIGINS` (comma-separated; the default is `http://localhost:5173`). Allowed methods: GET, POST, PUT, PATCH, DELETE; allowed headers: `Authorization`, `Content-Type`.
  - Sign in with `POST /admin/auth/login` (an admin token lasts 8 hours). The role decides what an admin may call (Super Admin, Support, Finance, Verification): a refused call is 403 and is written to the audit log.
  - **Live badges:** connect Socket.io with `auth: { token }` using the admin token. Admins join `admin:<role>` and `admin:all`; the `admin:counts` event carries the dashboard counters (also `GET /admin/dashboard/counts`).
- **In production:** put Nginx in front, terminate HTTPS there, set `TRUST_PROXY=1`, `NODE_ENV=production` (which refuses `OTP_TRANSPORT=console`) and `CORS_ORIGINS` to the dashboard's real origin. Run one server process: the scheduler runs inside it (a second process would run every job twice; set `SCHEDULER_ENABLED=false` on it).

## Folder layout

```
src/
  app.js            createApp(deps): the Express app, no listen (tests use it directly)
  server.js         real dependencies + http server
  config/           index.js (database), app.js (server settings), rules.js (fixed numbers from the requirements)
  lib/              clock, errors and error codes, responses, validation (zod), pagination, phone, password, logger, time, serializers
  middleware/       request context (req.now), not found, error handler
  routes/           one *.routes.js per area, all mounted at /api/v1; registry.js records every route for the docs test
  controllers/      read req.valid, call a service, send the response
  notifications/    catalog (types and bilingual texts) and the notifier (socket events, FCM push, the debounced admin counters)
  sockets/          the Socket.io server, the event names and the live-location tracker
  integrations/     OTP senders, the FCM sender, OSRM and Nominatim clients (the WhatsApp sender comes in phase B27)
  services/         business rules; db/ repositories; jobs/ the scheduled jobs, their notifications and the node-cron scheduler
  serializers/      how users, rides, bookings and wallet rows look in answers
scripts/            database tools, the volume and load setup, the smoke checks, create-super-admin
load/               the k6 load test and its results (RESULTS.md)
docs/               openapi.yaml, socket-events.md
tests/              database tests (phase*.test.js), API tests (api/bNN.*.test.js), helpers, fakes
```

### Rules every change follows

- **Time:** business time comes from `req.now` (one clock reading per request). Never `new Date()` for business time, never `NOW()` in SQL. Business time is **whole seconds** (`src/lib/clock.js`): MySQL `DATETIME` rounds fractions, which once let a used OTP code look valid for a moment.
- **Routes:** every route is added with `route(router, method, path, ...)` from `src/routes/registry.js`, and documented in `docs/openapi.yaml`. The docs test fails otherwise.
- **Errors:** services throw `new AppError(code, message, details)`. Every code must be in `src/lib/errorCodes.js`.
