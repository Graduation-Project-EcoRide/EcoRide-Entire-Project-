e # EcoRide backend roadmap (REST API, Socket.io, notifications, scheduler)

**Status: every phase is done except B27 (WhatsApp OTP sender), which waits for the owner's Meta account (M7); B29 is approved. After B27: `npm run smoke:whatsapp` and the load test again with `NODE_ENV=production OTP_TRANSPORT=whatsapp`.** See the progress section below.

- **Written for:** the AI coding agent that builds the backend, and the project team. Every phase says exactly what to build, so the agent makes no design decisions. If something isn't covered, stop and ask the owner.
- **Sources of truth, in order:**
  1. `code/DataBase/schema.sql` (tables and columns, after the B1 fix) and `code/DataBase/Schema diagram.md`.
  2. The owner's decisions: `documentation/database-roadmap.md` Part B (D1–D13, O1–O14), and `documentation/backend-fixes.md` (F1–F50; the "F" numbers below refer to it).
  3. `documentation/EcoRide x4.docx`, called "X4" below: its **text** for business rules and the tech stack. Ignore its pictures; the class and schema pictures are outdated. FR, NFR and UC numbers refer to X4 (FR01–FR26, NFR01–NFR07, UC-ER-01–UC-ER-26, written UC-01…UC-26 below).
- **Built on:** the finished database layer in `code/backend/src/{db,services,jobs}` (14 database phases, all tests passing). This roadmap adds the HTTP API, Socket.io, push notifications, external integrations and the scheduler on top of it. It reuses the existing repositories and services; it never re-implements them.

---

## Rules for the AI that executes this roadmap

1. **One phase at a time.** Work only on the current phase, and only on what it says. Don't start the next phase on your own.
2. **A phase is complete only when its new tests and all earlier tests pass** (the 18 database test files and every earlier `tests/api` file), and `npm run lint` shows 0 errors. Never skip, delete, weaken or `.skip` a test to make it pass. If an earlier test must change because a phase changes an approved behaviour (only B1 does), the phase says so exactly.
3. **Report after each phase**, then ask for approval and wait. The report has:
   - the files created or changed;
   - the endpoints and socket events added;
   - the commands run and their results, including the exact test totals (suites and tests passed);
   - any open issues.
4. **Things you cannot set up yourself.** If a tool, technology, account, API or key is missing or does not work, STOP. Tell the owner exactly what to do, step by step, then wait, and verify it works before continuing. Never replace it with a mock or an alternative without the owner's approval. The only approved test doubles are the ones in F16 (Part C10).
5. **No schema or stack changes** without the owner's approval. Approved so far: O14 (B1) and the libraries in Part C12. Don't add tables, columns, libraries or tools that this file doesn't list. Adding repository functions is allowed when a phase lists them.
6. **If something is unclear, ask** instead of guessing.
7. **Secrets** live only in the project-root `.env`, with the key names (no values) in `.env.example`. Never print, log, hardcode or commit a secret. When a phase needs a new generated secret, the agent writes it into `.env` without showing it.
8. **The real database.** Automated tests use `ecoride_test` only. Rebuilding `ecoride` drops it: ask the owner in chat every time. Never run a job, script or test against `ecoride` unless the phase says so and the owner agreed.
9. **No git.** The GitHub repository exists but is not used for now (F19). Don't run git commands or commit unless the owner asks.
10. **Progress.** After the owner approves a phase, update the progress section of this file: the phase, the date, the test totals, and notes. A new session starts from there.
11. **Update the docs in every phase that adds or changes an endpoint or event:**
    - `code/backend/docs/openapi.yaml`, enforced by the docs test (Part C11);
    - `code/backend/docs/socket-events.md`;
    - `code/backend/README.md`, the developer guide.
12. **Read before coding.** At the start of every phase, read this file's Part C, the phase itself, and the existing code it names. Keep the lock order from `src/db/bookingRepo.js` (ride → booking → user), the money rules (integer cents, conditional `UPDATE`s) and the time rule (pass `now`, never `NOW()`) from `database-roadmap.md` Part C.

---

## Things the owner sets up by hand

| #   | What                                                                                                                                                                                                                                                                                                                    | Needed by          | State (2026-12-01)               |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | -------------------------------- |
| M1  | MySQL 8.0.46 with `ecoride`, `ecoride_test` and the `ecoride_app` account (`.env` DB keys)                                                                                                                                                                                                                              | all                | done                             |
| M2  | Docker Desktop                                                                                                                                                                                                                                                                                                          | B13                | done (29.10.1)                   |
| M3  | Self-hosted OSRM with the Jordan extract on `OSRM_URL` (`http://localhost:5000`)                                                                                                                                                                                                                                        | B13                | done, verified                   |
| M4  | Self-hosted Nominatim 4.4 with the Jordan extract on `NOMINATIM_URL` (`http://localhost:8080`)                                                                                                                                                                                                                          | B13                | done, verified                   |
| M5  | Firebase project and service-account JSON at `FIREBASE_SERVICE_ACCOUNT_PATH` (git-ignored)                                                                                                                                                                                                                              | B6                 | done, verified by a dry-run send |
| M6  | k6 (`C:\Program Files\k6\k6.exe`, on PATH in new terminals)                                                                                                                                                                                                                                                             | B28                | done (v2.4.0)                    |
| M7  | Meta WhatsApp Cloud API: a Meta developer account and app, the WhatsApp product, the test phone number and its **Phone number ID**, a permanent **access token** (system user), an approved **authentication template** with a copy-code button, and up to 5 verified test recipient numbers. Step-by-step list in B27. | B27                | **not done**                     |
| M8  | A phone with the Expo app, to see a real push arrive. Not needed in this roadmap: B6 checks the credentials with a dry run (F42).                                                                                                                                                                                       | frontend work      | later                            |
| M9  | GitHub repository                                                                                                                                                                                                                                                                                                       | not used now (F19) | exists                           |

Before B13, B18 and B28, the agent checks that the OSRM and Nominatim containers answer (`npm run smoke:maps`, from B13). If Docker or the containers are down, STOP and ask the owner to start them (`docker start jordan-osrm jordan-nominatim`).

---

## Progress

| Phase | Title                                                | State       | Date approved | Tests after the phase       | Notes                                                                                                                                         |
| ----- | ---------------------------------------------------- | ----------- | ------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| —     | Baseline before B1                                   | measured    | 2026-12-01    | 17 of 18 suites, 647 tests  | `phase2.schema` fails to load (F2), which hides its 159 tests.                                                                                |
| B1    | Database and documentation fixes                     | approved    | 2026-12-01    | 18 of 18 suites, 809 tests  | O14 applied; `ecoride` and `ecoride_test` rebuilt, 6 checks pass on both.                                                                     |
| B2    | HTTP foundation                                      | approved    | 2026-12-01    | 20 of 20 suites, 834 tests  | Health endpoint, docs, lint 0 problems, coverage 99% lines.                                                                                   |
| B3    | Authentication core, roles, admin login              | approved    | 2026-12-01    | 21 of 21 suites, 853 tests  | Admin login, roles, audit of refused access, create-super-admin script.                                                                       |
| B4    | OTP service                                          | approved    | 2026-12-01    | 22 of 22 suites, 867 tests  | OTP limits, expiry, attempts; console sender (dev only).                                                                                      |
| B5    | User registration and login flows                    | approved    | 2026-12-01    | 23 of 23 suites, 886 tests  | 9 auth endpoints; whole-second business time (OTP reuse bug fixed).                                                                           |
| B6    | Real time and notifications                          | approved    | 2026-12-01    | 24 of 24 suites, 908 tests  | Socket.io, notifier, FCM (dry run OK), bilingual push, retries.                                                                               |
| B7    | Profile and account management                       | approved    | 2026-12-01    | 25 of 25 suites, 928 tests  | 13 endpoints; private uploads; phone change; account deletion.                                                                                |
| B8    | Driver onboarding (user side)                        | approved    | 2026-12-01    | 26 of 26 suites, 943 tests  | 4 endpoints; application, renewal, vehicle change; admin alerts.                                                                              |
| B9    | Driver verification (admin)                          | approved    | 2026-12-01    | 27 of 27 suites, 961 tests  | 5 endpoints; whole-item decisions; reason codes; audit.                                                                                       |
| B10   | Super Admin: admins, settings, audit log, broadcasts | approved    | 2026-12-01    | 28 of 28 suites, 979 tests  | 8 endpoints; settings rules; audit view; 24 h maintenance broadcast.                                                                          |
| B11   | Wallet (user side)                                   | approved    | 2026-12-01    | 29 of 29 suites, 997 tests  | 4 endpoints; CliQ top-ups; withdrawals; concurrency tested.                                                                                   |
| B12   | Finance admin                                        | approved    | 2026-12-01    | 30 of 30 suites, 1019 tests | 11 endpoints; top-up approval with debt recovery; payout of banned user.                                                                      |
| B13   | Maps integration (OSRM, Nominatim)                   | approved    | 2026-12-01    | 31 of 31 suites, 1034 tests | 3 endpoints; real smoke check passes (Nominatim 406 Accept header fixed).                                                                     |
| B14   | Rides: create, list, edit                            | approved    | 2026-12-01    | 32 of 32 suites, 1058 tests | 4 endpoints; route via OSRM; edit rules; phase5 constant count 44 to 45.                                                                      |
| B15   | Search and booking requests                          | approved    | 2026-12-01    | 33 of 33 suites, 1082 tests | 6 endpoints; Opus review fixed 3 races and added F51 (change password).                                                                       |
| B16   | Driver request management                            | approved    | 2026-12-01    | 34 of 34 suites, 1096 tests | 4 endpoints; accept, reject, expire on the spot; retryOnDeadlock in db/tx.js.                                                                 |
| B17   | Cancellations                                        | approved    | 2026-12-01    | 35 of 35 suites, 1113 tests | 4 endpoints + cancel extended; windows; flagDriverIfNeeded extracted.                                                                         |
| B18   | Ride start and live tracking                         | approved    | 2026-12-01    | 36 of 36 suites, 1126 tests | 2 endpoints + location:update socket event; in-memory tracker.                                                                                |
| B19   | Passenger progress and ending the ride               | approved    | 2026-12-01    | 37 of 37 suites, 1137 tests | 5 driver endpoints; peekGap/clearGap in the tracker.                                                                                          |
| B20   | Payment after the trip, ratings, history             | approved    | 2026-12-01    | 38 of 38 suites, 1147 tests | 5 endpoints; ride history carries fareTotal.                                                                                                  |
| B21   | Chat                                                 | approved    | 2026-12-01    | 39 of 39 suites, 1155 tests | 2 endpoints; CHAT_MESSAGE is the one non-bilingual type.                                                                                      |
| B22   | Support requests and SOS (user side)                 | approved    | 2026-12-01    | 40 of 40 suites, 1169 tests | 4 endpoints; SOS dedup under a user-row lock.                                                                                                 |
| B23   | Support admin: tickets and disputes                  | approved    | 2026-12-01    | 41 of 41 suites, 1184 tests | 10 endpoints; cash decisions and reversals.                                                                                                   |
| B24   | Support admin: users and force-cancel                | approved    | 2026-12-01    | 42 of 42 suites, 1197 tests | 7 endpoints; suspend, ban, reinstate, force-cancel.                                                                                           |
| B25   | Reports and dashboard counters                       | approved    | 2026-12-01    | 43 of 43 suites, 1213 tests | 5 endpoints; admin:counts debounced push.                                                                                                     |
| B26   | Scheduler                                            | approved    | 2026-12-01    | 44 of 44 suites, 1234 tests | node-cron; 10 jobs wired; Opus review fixed 4 issues (B17-B26).                                                                               |
| B27   | WhatsApp Cloud API sender (needs M7)                 | not started |               |                             |                                                                                                                                               |
| B28   | Load test, coverage and documentation check          | approved    | 2026-12-01    | 45 of 45 suites, 1245 tests | k6: search p95 47 ms, book p95 86 ms; lines 98.96%, services 98.9%; 99 OpenAPI examples.                                                      |
| B29   | End-to-end user flows                                | approved    | 2026-12-01    | 57 of 57 suites, 1298 tests | 12 e2e flows; lines 98.98%; smoke maps + FCM pass; fixed late-removal counting in `lateCancellationsByDriver`; UC-21/UC-23 conflict reported. |
| B30   | Map tile proxy (F53, added for the frontend integration) | done        | 2026-12-13    | b30.tiles 7 of 7 | `GET /api/v1/geo/tiles/{z}/{x}/{y}.png`: public, rate-limited, OSM tiles fetched with an identifying User-Agent, 7-day disk cache, at most 2 downloads at a time, `TILES_UNAVAILABLE`. |

Phase order follows dependencies: no phase uses anything a later phase builds. B27 can be moved after B29 if the owner approves (F25), because B28 and B29 use the approved fake OTP sender.

**Review after B15 (2026-12-01).** B1–B15 were reviewed; three fixes were made, each with a regression test, and one owner addition (suite: 33 suites, 1082 tests):

1. `bookingService.requestBooking` locks the passenger's `user` row right after the ride row, before any plain read, so parallel requests on different rides cannot pass the 3-pending limit.
2. `otpService.request` runs under a MySQL named lock per phone (`withNamedLock` in `src/db/tx.js`), so parallel requests cannot pass the OTP send limits.
3. A password reset also clears the device token and closes the old sockets (`{ to: 'disconnect', userId }`).
4. Owner decision F51: `POST /me/password` (change the password while signed in), tests in `tests/api/b07.profile.test.js`.

Rules for the later phases that come out of this review:

- **Snapshot rule:** InnoDB (REPEATABLE READ) takes a transaction's snapshot at its first plain `SELECT`. A limit or balance check that relies on a lock must take that lock (`FOR UPDATE`) **before** any plain read in the same transaction, or it reads stale counts. Every new "at most N" rule gets a parallel-request test.
- **B16 deadlock risk:** `bookingRepo.accept` cancels the passenger's overlapping pending requests on OTHER rides with a `FOR UPDATE` join, which locks those rides after holding its own ride. A passenger's request on one of those rides at the same moment can deadlock with it (MySQL error 1213, today a 500). In B16, catch errno 1213 around accept and retry the whole transaction once (it has no side effects outside the database), and add a parallel test (accept on R1 while the same passenger requests R2 in the same window).
- Services that collect `notifications` inside a transaction function must not be retried as a whole without resetting that array.

**Review after B26 (2026-12-01).** B16–B26 were reviewed (closely B17, B18, B19, B24, B26). Four fixes, each with a regression test that fails without it (suite: 44 suites, 1234 tests):

1. **Stale ride read after the ride lock (B17, B19).** `bookingRepo.lockRideOf` starts with a plain read, so the transaction's snapshot is fixed BEFORE it waits for the ride lock. `cancellationService` and `tripService` then read the ride's status with a plain read, which could show the ride as it was before the other transaction committed: a driver could remove a passenger from a ride that had just been started (reproduced: 200 instead of 409). Both now read the ride with `FOR UPDATE`; `completion.dropOffRider` too. The trap is documented at `lockRideOf`.
2. **Tracker bursts (B18).** One ride's fixes are now handled one at a time (a promise chain per ride). Before, two fixes arriving together (a phone flushing its buffer after a reconnect) could both pass the 4-second throttle.
3. **GPS glitches (B18).** A fix implying more than `GPS_MAX_SPEED_KMH` (200) since the last counted point is ignored (`IMPLAUSIBLE_JUMP`): no distance, not shown to passengers. If glitches last 5 minutes it becomes a normal GPS gap. The test drives were 0.5 km per 5 s (360 km/h) and now use 0.5 km per 10 s.
4. **Scheduler (B26).** `rideReminders` runs with `now` at the start of the minute, so a run that fires late does not leave a gap between windows (a ride departing in that second missed its reminder). A failure while building notifications after a job committed is now logged as `notifications failed`, and the job's result is still returned.

Rules for the later phases:

- **After `lockRideOf` (or any lock taken after a plain read), read what you decide on with `FOR UPDATE`.** The snapshot rule above applies to every helper that reads before it locks.
- Anything that processes a stream from one client (socket events) and awaits in the middle must serialise per key, or check and update its state before the first `await`.
- Test data should be physically plausible (speeds, times); the code is allowed to reject impossible input.

---

## Part C. Conventions every phase follows

### C1. Folders and files (all under `code/backend/`)

```
src/
  app.js                    createApp(deps) -> Express app (no listen); used by tests and server.js
  server.js                 builds the real deps, http server, Socket.io, scheduler; listens on HOST:PORT
  config/index.js           (exists) DB settings; do not change its REQUIRED list
  config/app.js             loadAppConfig(env): server settings (Part C2)
  config/rules.js           (exists) fixed numbers from X4; new constants are added here only when a phase says so
  lib/                      clock, errors, errorCodes, respond, validate, pagination, phone, password, tokens, files, logger, time, serialize
  middleware/               requestContext, auth, rateLimits, upload, errorHandler, notFound
  routes/                   index.js mounts every *.routes.js at /api/v1; registry.js records every route
  routes/admin/             admin routers (paths start with /admin)
  controllers/              one file per router; read req.valid, call a service, send a response; no business rules
  controllers/admin/
  services/                 (exists) business rules; new services listed per phase
  serializers/              DB row -> API JSON (camelCase), one file per resource
  integrations/             osrm.js, nominatim.js, otp/{index,console,whatsapp}.js, push/fcm.js
  notifications/            catalog.js (types and bilingual texts), notifier.js
  sockets/                  index.js (attach), events.js (event names), tracker.js (live location)
  jobs/                     (exists) job functions; scheduler.js added in B26
  db/                       (exists) repositories
docs/openapi.yaml           OpenAPI 3.1.0, every endpoint
docs/socket-events.md       every Socket.io event and every notification type
load/                       k6 script and results (B28)
scripts/                    (exists) + create-super-admin.js, smoke-fcm.js, smoke-maps.js, smoke-whatsapp.js, load-setup.js
tests/api/bNN.<name>.test.js     tests for phase BNN (b02 ... b28)
tests/e2e/<flow>.test.js         B29
tests/fakes/                otpSender.js, pushSender.js, mapsServer.js, whatsappServer.js
tests/helpers/api.js        makeApp, fakeClock, tokens, rebuildTestDb (B2)
storage/                    default UPLOAD_DIR, git-ignored
```

The layers follow NFR05 and X4 §4.1: routes and controllers (validation, JWT, role) → services (rules) → `db/` repositories (SQL in transactions).

### C2. Configuration (`src/config/app.js`) and `.env`

`loadAppConfig(env)` returns a frozen object and throws an error that names the missing keys, never their values. Every key below goes in `.env.example`, with an empty value for secrets.

| Key                                                                                                                             | Default                 | Rule                                                                            | Added in |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ------------------------------------------------------------------------------- | -------- |
| `NODE_ENV`                                                                                                                      | `development`           | `development`, `test` or `production`                                           | B2       |
| `HOST`                                                                                                                          | `0.0.0.0`               | so the Expo app on the same Wi-Fi can reach the server                          | B2       |
| `PORT`                                                                                                                          | `3000`                  |                                                                                 | B2       |
| `CORS_ORIGINS`                                                                                                                  | `http://localhost:5173` | comma-separated; the Vite dashboard's origin                                    | B2       |
| `TRUST_PROXY`                                                                                                                   | `0`                     | passed to `app.set('trust proxy', n)`; `1` behind Nginx                         | B2       |
| `LOG_LEVEL`                                                                                                                     | `info`                  | pino level; tests use `silent`                                                  | B2       |
| `JWT_USER_SECRET`                                                                                                               | none                    | required, at least 32 characters, generated by the agent                        | B3       |
| `JWT_ADMIN_SECRET`                                                                                                              | none                    | required, at least 32 characters, different from the user secret                | B3       |
| `OTP_TRANSPORT`                                                                                                                 | `console`               | `console` or `whatsapp`. `console` is refused when `NODE_ENV=production` (F16). | B4       |
| `FIREBASE_SERVICE_ACCOUNT_PATH`                                                                                                 | exists                  | absolute, or relative to the project root; required by `server.js`              | B6       |
| `UPLOAD_DIR`                                                                                                                    | `code/backend/storage`  | absolute, or relative to `code/backend`                                         | B7       |
| `OSRM_URL`, `NOMINATIM_URL`                                                                                                     | exist                   | no trailing slash                                                               | B13      |
| `SCHEDULER_ENABLED`                                                                                                             | `true`                  | `false` turns the scheduler off (load tests)                                    | B26      |
| `WHATSAPP_API_VERSION`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANG` | none                    | required when `OTP_TRANSPORT=whatsapp`                                          | B27      |

`server.js` uses the pool for `DB_NAME` (`ecoride`). Starting the server with the environment variable `DB_NAME=ecoride_test` points it at the test database; dotenv does not override variables that are already set. Only B28 does this.

### C3. Request and response format

- **Base path:** every endpoint is under `/api/v1` (NFR05). Admin endpoints are under `/api/v1/admin`. JSON bodies only, except the multipart uploads named in a phase. Body limit `100kb`.
- **Success:** `{ "data": <object|array> }`. Lists add `"meta": { "page": 1, "pageSize": 20, "hasMore": false }`. `201` means created, `202` means accepted (an OTP was sent), and `204` has no body.
- **Error:** `{ "error": { "code": "TOO_MANY_PENDING_REQUESTS", "message": "You already have 3 pending requests.", "details": { ... } } }`. `details` is optional. For `VALIDATION_FAILED` it is `[{ "path": "phone", "message": "..." }]`. Messages are English sentences; the apps translate by `code` (NFR04, F44).
- **Pagination:** query `page` (an integer, at least 1, default 1) and `pageSize` (1–100, default 20). Use `lib/pagination.js`: `toLimitOffset({page, pageSize})` returns `{limit: pageSize + 1, offset: (page - 1) * pageSize}`, and `pageOf(rows, page, pageSize)` returns `{items: first pageSize rows, meta: {page, pageSize, hasMore: rows.length > pageSize}}`. The repositories cap `limit` at 200.
- **Formats** (serializers do this):
  - Ids are integers and field names are camelCase.
  - Money is a string with 2 decimals (`"12.50"`), as `mysql2` returns DECIMAL. Rates are strings with 3 decimals.
  - Distances are numbers in km with 2 decimals.
  - `DATETIME` values are `toISOString()` (UTC, ends in `Z`). `DATE` values are `"YYYY-MM-DD"`.
  - A point is `{ "lng": 35.9066, "lat": 31.9640 }`. A route is `[[lng, lat], ...]`.
  - A file is a URL path to an authenticated endpoint (for example `"/api/v1/users/4/photo"`), never a storage path.
- **Validation:** zod 4 schemas, all `.strict()`. `lib/validate.js` exports `validate({ body, query, params })`, which puts the parsed values on `req.valid.body`, `req.valid.query` and `req.valid.params`. In Express 5 `req.query` is read-only, so never assign to it. A failure gives 422 `VALIDATION_FAILED`.
- **Shared field rules** (`lib/validate.js` exports them):
  - `phone`: normalised by `lib/phone.js` (Part C7).
  - `password`: 8–64 characters, at least one letter and one digit.
  - `money(min, max)`: a string `^\d{1,4}(\.\d{1,2})?$`, converted with `toCents`.
  - `point`: `{lng: number 34.88–39.31, lat: number 29.18–33.38}`. Outside that box: `OUTSIDE_JORDAN`.
  - `place`: `{address: string 1–255 trimmed, lng, lat}`.
  - `isoDateTime`: an ISO 8601 string with an offset or `Z`.
  - `date`: `YYYY-MM-DD`.
  - `id`: an integer from 1 to 2147483647.
  - `reason`: a string 1–500 trimmed.

### C4. Error codes

All codes live in `src/lib/errorCodes.js` as `{ CODE: httpStatus }`. `new AppError(code, message, details)` (`lib/errors.js`) throws a `TypeError` if the code is not in the table; a test checks this. Each phase adds its codes to the table and documents them in OpenAPI. The general codes, added in B2:

| Code                    | Status | When                                                                                               |
| ----------------------- | ------ | -------------------------------------------------------------------------------------------------- |
| `BAD_JSON`              | 400    | the body is not valid JSON                                                                         |
| `UNAUTHENTICATED`       | 401    | missing, invalid, expired or revoked token                                                         |
| `FORBIDDEN`             | 403    | the role or ownership does not allow it                                                            |
| `NOT_FOUND`             | 404    | the resource does not exist, or is not visible to this caller                                      |
| `ROUTE_NOT_FOUND`       | 404    | unknown URL                                                                                        |
| `CONFLICT`              | 409    | a unique key failed (DbError `CONFLICT`)                                                           |
| `INVALID_STATE`         | 409    | a CHECK failed (DbError `INVALID_STATE`)                                                           |
| `IMMUTABLE`             | 409    | an append-only row was touched (DbError `IMMUTABLE`)                                               |
| `FILE_TOO_LARGE`        | 413    | an upload is over 5 MB                                                                             |
| `UNSUPPORTED_FILE_TYPE` | 415    | the file's first bytes are not an allowed type                                                     |
| `VALIDATION_FAILED`     | 422    | input failed validation                                                                            |
| `OUTSIDE_JORDAN`        | 422    | a coordinate is outside Jordan                                                                     |
| `RATE_LIMITED`          | 429    | an IP rate limit was hit                                                                           |
| `INTERNAL_ERROR`        | 500    | anything unexpected; the message is "Something went wrong" and the stack is logged, never returned |
| `SERVICE_UNAVAILABLE`   | 503    | the database is unreachable                                                                        |

`middleware/errorHandler.js` maps errors in this order:

1. `AppError` → its status.
2. A body-parser error with `type === 'entity.parse.failed'` → `BAD_JSON`.
3. A multer `LIMIT_FILE_SIZE` error → `FILE_TOO_LARGE`.
4. `DbError` (`src/db/errors.js`): `CONFLICT` → 409 `CONFLICT` with `details.constraint`, `INVALID_STATE` → 409, `IMMUTABLE` → 409, `NOT_FOUND_REF` → 404 `NOT_FOUND`.
5. `BookingError`, `RideError`, `LedgerError` or `CompletionError`, whose `code` is in the table → that status. `NOT_PENDING` is added in B12, `RIDE_AFTER_REVERIFICATION` in B14, `RIDE_FULL` in B16, `NOT_IN_PROGRESS` in B19.
6. Anything else → 500 `INTERNAL_ERROR`. `LedgerError HOLD_UNDERFLOW` is always a 500, because it means a bug.

Services should throw `AppError` themselves. Mappings 4 and 5 are only a safety net.

### C5. Authentication and roles

- **Header:** `Authorization: Bearer <jwt>`. Tokens are HS256 and verified with `algorithms: ['HS256']`.
  - User token: `{ sub: userId, typ: 'user', tv: token_version }`, `JWT_USER_SECRET`, expires in 30 days.
  - Admin token: `{ sub: adminId, typ: 'admin', role, tv }`, `JWT_ADMIN_SECRET`, expires in 8 hours (F20).
- **`requireUser`** (`middleware/auth.js`): verifies the token and loads `user` by id. It sets `req.user` (the row) and `req.userId`. It fails with:
  - 401 `UNAUTHENTICATED` when the token is bad, the user is missing or `deleted`, or `tv !== token_version`;
  - 403 `ACCOUNT_NOT_VERIFIED` when the user is `inactive`;
  - 403 `ACCOUNT_SUSPENDED` when `suspended`;
  - 403 `ACCOUNT_BANNED` when `banned`.

  Suspending or banning bumps `token_version`, so those users usually get 401 first; both answers are correct.

- **`requireDriver({ allowSuspended })`:** `requireUser`, plus the `driver_profile` must exist with `driver_status = 'approved'` (or `'suspended'` when `allowSuspended`). Otherwise 403 `DRIVER_NOT_APPROVED`. Sets `req.driver`.
- **`requireAdmin(...roles)`:** verifies the admin token, loads `admin`, and checks `is_active` and `tv`. If `roles` is not empty, `admin.role` must be one of them; there is no superuser (F40). Otherwise 403 `FORBIDDEN`, and `auditRepo.record` writes `{ adminId, action: 'access_denied', targetType: 'endpoint', targetId: null, reason: '<METHOD> <originalUrl>' (first 500 chars) }` on the pool (FR04 exception). Sets `req.admin`.
- **Public endpoints** (no token): `/api/v1/health`, `/api/v1/auth/*` except logout, `/api/v1/admin/auth/login`, and `/api/docs` with `/api/openapi.json`.
- **Rate limits** (express-rate-limit 8, memory store, `standardHeaders: 'draft-8'`, `legacyHeaders: false`, handler → `RATE_LIMITED`; the numbers come from `deps.limits` so tests can lower them, F21):
  - `otpLimiter`: 10 requests per 15 minutes per IP;
  - `loginLimiter`: 20 per 15 minutes per IP.

### C6. Time

- `deps.clock.now()` is the only clock. The real clock is `lib/clock.js` (`{ now: () => new Date() }`). Tests use `fakeClock` (Part C11).
- `middleware/requestContext.js` sets `req.now = deps.clock.now()` once per request. Controllers pass `req.now` to services as `now`. Code never calls `new Date()` for business time, and SQL never uses `NOW()`.
- **Business time is whole seconds** (added in B5): MySQL `DATETIME` has no fractions and rounds what it is given, so a time written at `10:00:00.7` is stored as `10:00:01`, which is in the future of the moment it was written. `lib/clock.js` `realClock`, the test `fakeClock` and `req.now` all cut to whole seconds, and a service that receives a `now` from elsewhere uses `wholeSeconds(now)` first (as `otpService` does). Never store `new Date()` directly.
- Everything is stored and returned in UTC. The apps send times with an offset. "Jordan date" means the calendar date in `Asia/Amman`: use `rideRepo.localDate` and `lib/time.js` `ammanDayRange('YYYY-MM-DD')`, which returns `{ startUtc, endUtc }` computed with `Intl` (never a hard-coded +3).

### C7. Phones, passwords and files

- **`lib/phone.js` `normalizeJordanMobile(input)`:** remove spaces, dashes and brackets, then:
  - `^07([789]\d{7})$` → `+9627$1`
  - `^9627([789]\d{7})$` → `+9627$1`
  - `^009627([789]\d{7})$` → `+9627$1`
  - `^\+9627([789]\d{7})$` → unchanged
  - anything else → `null`, which gives `VALIDATION_FAILED` "Enter a Jordanian mobile number" (D5).
- **`lib/password.js`:** `hash(pw)` is bcrypt cost 10; `verify(pw, hash)`.
- **`lib/files.js` (B7)** stores private files: `save({ kind, userId, buffer, ext })` writes `<UPLOAD_DIR>/<kind>/<userId>/<crypto.randomUUID()>.<ext>` and returns the relative path with forward slashes. Kinds: `photos`, `documents`, `proofs`, `evidence`. It also has `open(relPath)`, which returns a stream or throws `FILE_MISSING` (404), and `remove(relPath)`, which ignores a missing file. A relative path containing `..` or starting with `/` is refused.
- **`middleware/upload.js` (B7):**
  - multer `memoryStorage()`, `limits: { fileSize: 5 * 1024 * 1024, files: 3 }`.
  - After multer, every file's first bytes are checked: JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, PDF `25 50 44 46 2D`. Each field lists the types it allows. Anything else gives 415 `UNSUPPORTED_FILE_TYPE`.
  - Files are saved only after validation passes. If the transaction fails, the saved files are removed.

### C8. Transactions and notifications

- Every write runs in `withTransaction(deps.pool, async conn => …)`, using the existing repositories and services and keeping the lock order ride → booking → user.
- A service returns `{ result, notifications }`. `notifications` is a list of:
  - `{ to: 'user', userId, type, params }`, a push plus socket `notification`;
  - `{ to: 'admins', roles: [...], event, payload }`, a socket admin alert;
  - `{ to: 'room', room, event, payload }`, a socket only.

  The controller calls `deps.notifier.dispatch(notifications)` **after** the transaction has committed and does not wait for it. A failed send never fails the request.

- An audit row (`auditRepo.record`) is written in the **same** transaction as the admin action it records. Action names are snake_case verbs, listed per phase.

### C9. Notifications and Socket.io (built in B6)

- **Push:** FCM through firebase-admin 14's modular API (F42):
  - `title: 'EcoRide'`, `body: '<en> · <ar>'` (F13);
  - `data`: `{ type, ...params as strings }`;
  - `android.priority: 'high'`, `apns.headers['apns-priority']: '10'`.

  The text for each type is in `src/notifications/catalog.js`. Retries are in memory after 1 s, 5 s and 30 s (F15), with a 5-second send timeout (NFR02). The FCM errors `messaging/registration-token-not-registered` and `messaging/invalid-registration-token` clear the token with `userRepo.clearDeviceTokenIf(userId, token)`.

- **Socket.io 4:**
  - Path `/socket.io`, CORS from `CORS_ORIGINS`. The client sends `auth: { token }`, a user or admin JWT checked like REST.
  - Rooms: users join `user:<id>`; admins join `admin:<role>` and `admin:all`; ride members join `ride:<id>` with `ride:join`.
  - Event names are constants in `src/sockets/events.js` and documented in `docs/socket-events.md`.
- When a user's or admin's `token_version` goes up, the service adds the notification `{ to: 'disconnect', userId | adminId }`, and the notifier calls `io.in(room).disconnectSockets(true)` (F49).

### C10. Approved test doubles (F16)

- `tests/fakes/otpSender.js`: `{ send({phone, code, purpose}), sent: [], lastCode(phone) }`.
- `tests/fakes/pushSender.js`: `{ send(message), sent: [], failNext(code) }`.
- `tests/fakes/mapsServer.js` (B13): a local `http` server on port 0 that answers OSRM `/route/v1/driving/...` and Nominatim `/search`, `/reverse` and `/status` from canned data, with switches for errors and delays.
- `tests/fakes/whatsappServer.js` (B27): a local fake of the Graph API messages endpoint.

Nothing else may be faked. The database is always the real `ecoride_test`. Each integration has a real smoke script that the owner watches once.

### C11. Tests

- **Framework:** Jest 30 and supertest 7 (existing), run one file at a time (`maxWorkers: 1`). Test files: `tests/api/bNN.<name>.test.js`, and `tests/e2e/*.test.js` in B29.
- **`tests/helpers/api.js` (B2):**
  - `makeApp(overrides)` builds `createApp(deps)` with:
    - the pool `createPool(config.db.testName)`; it throws if the pool's database is not `DB_TEST_NAME`;
    - `fakeClock()`, the fake senders, a silent logger, a temp `UPLOAD_DIR` (`os.tmpdir()/ecoride-test-<pid>`), and test limits.

    It returns `{ app, deps, clock, push, otp, close }`.

  - `fakeClock(start = new Date())` returns `{ now(), set(date), advance(ms) }`.
  - `userToken(userId)` and `adminToken(adminId)` sign tokens for seed accounts with their current `token_version`.
  - `rebuildTestDb()` runs `node scripts/reset-db.js ecoride_test --seed` with `spawnSync` and throws on failure.

- **Isolation:** every API test file that writes through the HTTP API (which commits) calls `rebuildTestDb()` in `afterAll`, and `deps.close()` (which closes the pool and Socket.io). Seed ids are fixed (Part C13), so tests can use them.
- **Money check:** after a test that moves money, run the 6 consistency queries with the helper `expectChecksClean(pool)`, which reuses `tests/helpers/scenario.js` `checksClean`.
- **Docs test** (`tests/api/b02.docs.test.js`, runs in every later phase too):
  - `docs/openapi.yaml` parses with `yaml`, and its `openapi` is `3.1.0`.
  - Every route in `src/routes/registry.js` exists in OpenAPI and every OpenAPI operation is registered. Paths are compared after converting `:id` to `{id}`.
  - Every operation has a unique `operationId`, `tags` and `responses`, and every non-public operation has `security`.
  - Every error code in `errorCodes.js` appears in OpenAPI `components.schemas.ErrorCode.enum`.
  - Every event in `src/sockets/events.js` and every type in `notifications/catalog.js` appears in `docs/socket-events.md`.
- **Commands** (from `code/backend`):
  - `npx jest tests/api/bNN` for the phase's file(s);
  - `npm test` for everything; it must pass;
  - `npm run lint`, which must show 0 errors.

### C12. Libraries (approved, F18; install with `npm install --save-exact`)

| Package                | Version | Phase |
| ---------------------- | ------- | ----- |
| express                | 5.3.0   | B2    |
| cors                   | 2.8.6   | B2    |
| helmet                 | 8.3.0   | B2    |
| zod                    | 4.6.7   | B2    |
| pino                   | 10.4.0  | B2    |
| pino-http              | 11.0.0  | B2    |
| swagger-ui-express     | 5.0.1   | B2    |
| yaml                   | 2.9.1   | B2    |
| eslint (dev)           | 10.16.0 | B2    |
| @eslint/js (dev)       | 10.0.1  | B2    |
| globals (dev)          | 17.14.0 | B2    |
| jsonwebtoken           | 9.0.3   | B3    |
| express-rate-limit     | 8.7.5   | B3    |
| socket.io              | 4.8.4   | B6    |
| firebase-admin         | 14.5.1  | B6    |
| socket.io-client (dev) | 4.8.4   | B6    |
| multer                 | 2.5.0   | B7    |
| node-cron              | 4.6.0   | B26   |

These stay: mysql2, dotenv, bcrypt, @turf/turf, jest, supertest. HTTP calls to OSRM, Nominatim and WhatsApp use Node 24's built-in `fetch` with `AbortSignal.timeout(ms)`.

### C13. Seed accounts used by tests (password `Test@1234`)

- **Admins:** 1 `super`, 2 `support`, 3 `finance`, 4 `verification`, 5 `support_old` (inactive).
- **Users:**
  - 1 Layla: approved electric driver, capacity 4.
  - 2 Omar: approved hybrid driver with a `pending_vehicle` change.
  - 3 Sara and 4 Khaled: passengers.
  - 5 Nour: pending driver.
  - 6 Rami: suspended account and driver.
  - 7 Dana: banned, balance −0.10.
  - 8: deleted.
  - 9 Lina: inactive.
  - 10 Yousef: driver application rejected, balance 0.
- **Rides:**
  - R3: in progress (Layla).
  - R4: available, Layla, departs at seed time + 1 day; booking 5 accepted (Khaled), booking 6 pending (Nour).
  - R5: full (Omar).
  - The others are past rides.
- Seed "live" times are relative to the moment the seed loaded. A test that uses `fakeClock` must start it at the real current time, or read the times from the rows.

---

## Part D. Phases

### Phase B1: Database and documentation fixes

**Goal.** Apply the approved database fix O14 (F7), repair the broken test (F2) and fix the outdated references (F1), so the whole existing suite passes again before any API work.

**Prerequisites.** M1. Read `backend-fixes.md` F1, F2 and F7.

**Steps**

1. **`code/DataBase/schema.sql`, table `wallet_transaction`:**
   - Delete the line `CONSTRAINT uq_wt_cliq_reference UNIQUE (cliq_reference),`.
   - After the `commission_ride_id` generated column, add:
     ```sql
       -- O14 helper (not in the diagram): a CliQ reference is "used" only while its top-up is pending or completed (F7).
       live_cliq_reference VARCHAR(50) GENERATED ALWAYS AS (IF(status <> 'rejected', cliq_reference, NULL)) STORED,
     ```
   - Next to the other unique constraints, add `CONSTRAINT uq_wt_live_cliq_reference UNIQUE (live_cliq_reference),`.
   - In the header comment, change "Two STORED generated helper columns" to "Three", and add `wallet_transaction.live_cliq_reference (O14)`.
2. **`code/backend/tests/phase2.schema.test.js`:**
   - Line 1 comment and line 69: `'Schema diagram.txt'` → `'Schema diagram.md'`.
   - `HELPERS`: `wallet_transaction: ['commission_ride_id', 'live_cliq_reference']`.
   - The helper-column query (line ~159): add `'live_cliq_reference'` to the `IN (...)` list and to the expected result (`STORED GENERATED`).
   - The index list (line ~167): replace `'uq_wt_cliq_reference'` with `'uq_wt_live_cliq_reference'`.
   - The breaking case "wallet: duplicate cliq_reference" (line ~276): expected constraint `'uq_wt_live_cliq_reference'`.
   - Add a valid case: "wallet: a rejected top-up's cliq_reference can be used again". Insert a top-up with `status: 'rejected', processed_by: 1, note: 'x'`, then return a pending top-up with the same reference; expect success.
   - Add a breaking case: "wallet: a completed top-up's cliq_reference cannot be reused" → 1062 `uq_wt_live_cliq_reference`.
3. **`code/backend/tests/phase8.wallet.test.js` line ~303:** expected constraint `'uq_wt_live_cliq_reference'`. Add a test: submit a top-up with reference R, reject it with `rejectTopup`, submit R again (succeeds), then submit R a third time (CONFLICT `uq_wt_live_cliq_reference`).
4. **`src/db/walletRepo.js` comment on `submitTopup`:** "A CliQ reference that is pending or completed gives CONFLICT (uq_wt_live_cliq_reference); a rejected one may be submitted again (O14)." No code change.
5. **`documentation/database-roadmap.md`:**
   - In the "Sources of truth" list: `Schema diagram.txt` → `Schema diagram.md`, `EcoRide_x3.docx` → `EcoRide x4.docx`.
   - Add a row to Part B: `| O14 | **CliQ reference reuse (F7):** generated helper wallet_transaction.live_cliq_reference = IF(status <> 'rejected', cliq_reference, NULL) with UNIQUE uq_wt_live_cliq_reference replaces uq_wt_cliq_reference, so a rejected top-up's reference can be submitted again. schema.sql only; the diagram is unchanged. |`
   - Do not rewrite anything else.
6. **`code/DataBase/README.md`:** every `Schema diagram.txt` → `Schema diagram.md`, and "2 generated helper columns" → "3".
7. **`CLAUDE.md`:**
   - `EcoRide_x3.docx` → `EcoRide x4.docx`, and `Schema diagram.txt` → `Schema diagram.md`.
   - Remove the sentence about `doc-sync-list.md` and the `doc-sync-list.md` entry under Layout.
   - Add: "Backend work follows `documentation/backend-roadmap.md` one phase at a time; owner decisions for the backend are in `documentation/backend-fixes.md`."
8. **Rebuild and check:**
   - `npm run db:reset -- ecoride_test --seed`, then `npm run db:checks -- ecoride_test`.
   - Then **ask the owner** before `npm run db:reset -- ecoride --seed --confirm-drop` (it replaces the real database). After a yes, run it and `npm run db:checks -- ecoride`.

**Testing**

- `npx jest tests/phase2.schema.test.js tests/phase8.wallet.test.js` passes.
- `npm test`: **18 of 18 suites pass**. The total is the 806 earlier tests plus the cases added in steps 2–3.
- `npm run db:checks -- ecoride_test`: all 6 checks pass.

**Done when**

- The full suite passes.
- `SHOW CREATE TABLE wallet_transaction` on `ecoride_test` shows `live_cliq_reference` and `uq_wt_live_cliq_reference`, and no `uq_wt_cliq_reference`.
- `CLAUDE.md`, `code/DataBase/README.md`, and every file under `code/backend/{src,tests,scripts}` no longer mention `Schema diagram.txt`, `EcoRide_x3` or `doc-sync-list`. Check with `grep -r`. The historical phase text in `database-roadmap.md` Part D, `backend-fixes.md` and this file may still name them.
- The owner has answered about rebuilding `ecoride`.

---

### Phase B2: HTTP foundation

**Goal.** An Express 5 app with the response and error format, validation, logging, CORS, security headers, health check, API documentation, linting and the test helpers that every later phase uses (NFR05, NFR01 health check).

**Prerequisites.** B1.

**Steps**

1. Install: `npm install --save-exact express@5.3.0 cors@2.8.6 helmet@8.3.0 zod@4.6.7 pino@10.4.0 pino-http@11.0.0 swagger-ui-express@5.0.1 yaml@2.9.1` and `npm install --save-exact --save-dev eslint@10.16.0 @eslint/js@10.0.1 globals@17.14.0`.
2. `package.json` scripts, added: `"start": "node src/server.js"`, `"dev": "node --watch src/server.js"`, `"lint": "eslint ."`.
3. `src/config/app.js`: `loadAppConfig(env)` for the B2 keys of Part C2. It loads dotenv the same way `config/index.js` does. Export `loadAppConfig` and a lazily built `appConfig()`.
4. `src/lib/`:
   - `clock.js`: `realClock = { now: () => new Date() }`.
   - `errorCodes.js`: the Part C4 table.
   - `errors.js`: `class AppError extends Error { constructor(code, message, details) }`. It sets `this.status` from the table and throws a `TypeError` for an unknown code.
   - `respond.js`: `ok(res, data, status = 200)`, `created(res, data)`, `accepted(res, data)`, `noContent(res)`, `page(res, items, meta)`.
   - `validate.js`: `validate({ body, query, params })` and the shared field schemas of Part C3. It converts zod 4 issues to `[{ path: issue.path.join('.'), message }]`.
   - `pagination.js`: `pageQuery` (a zod schema), `toLimitOffset` and `pageOf` (Part C3).
   - `phone.js` (Part C7). `password.js` (Part C7; uses the installed bcrypt).
   - `logger.js`: `createLogger(level)` returns a pino logger with `redact: ['req.headers.authorization', '*.password', '*.code', '*.token']`.
   - `time.js`: `ammanDayRange(dateStr)` and `ammanToday(now)` (Part C6).
   - `serialize.js`: `iso(d)`, `dateOnly(d)`, `money(s)` (keeps the string form, 2 decimals), `point(lng, lat)`.
5. `src/middleware/`:
   - `requestContext.js`: sets `req.now` and `req.deps`.
   - `notFound.js`: `ROUTE_NOT_FOUND`.
   - `errorHandler.js`: the Part C4 mapping. It logs 5xx errors with `req.log.error`.
6. `src/routes/registry.js`: `const routes = []`; `route(router, method, path, ...handlers)` calls `router[method](path, ...handlers)` and pushes `{ method: method.toUpperCase(), path: '/api/v1' + path }`; `list()` returns a copy. Every router uses `route(...)`, never `router.get(...)` directly.
7. `src/routes/index.js` builds one `express.Router()` and adds each `*.routes.js` module (each exports `register(router)`). `src/routes/health.routes.js` registers `GET /health` → `controllers/health.controller.js`:
   - runs `SELECT 1` on `deps.pool`;
   - success: 200 `{ data: { status: 'ok', db: 'ok', time: iso(req.now) } }`;
   - error: 503 `SERVICE_UNAVAILABLE`.
8. `src/app.js` `createApp(deps)`: `deps.pool` and `deps.clock` are required (throw otherwise). In this order:
   - `app.set('trust proxy', deps.config.trustProxy)`;
   - `helmet()`;
   - `cors({ origin: (origin, cb) => cb(null, !origin || deps.config.corsOrigins.includes(origin)), methods: ['GET','POST','PUT','PATCH','DELETE'], allowedHeaders: ['Authorization','Content-Type'], maxAge: 600 })`;
   - `pinoHttp({ logger: deps.logger })`;
   - `express.json({ limit: '100kb' })`;
   - `requestContext`;
   - `app.use('/api/v1', routes)`;
   - `GET /api/openapi.json`, which serves the parsed `docs/openapi.yaml`;
   - `app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec))`;
   - `notFound`, then `errorHandler`.
9. `src/server.js`: loads the config, builds `deps` (`pool` from `src/db/pool.js`, `realClock`, the logger), creates `http.createServer(createApp(deps))`, listens on `HOST:PORT`, and logs `EcoRide API listening on http://HOST:PORT`. On SIGINT or SIGTERM it closes the server and the pool.
10. `docs/openapi.yaml`:
    - `openapi: 3.1.0`, `info` (title "EcoRide API", version "1.0.0"), `servers: [{ url: / }]`.
    - `components.securitySchemes`: `userBearer` and `adminBearer` (both `http`, `bearer`, `JWT`).
    - `components.schemas`: `Error`, `ErrorCode` (enum of every code), `ValidationDetail`, `PageMeta`, `Money` (string, pattern `^-?\d+\.\d{2}$`), `Point`, `Place`.
    - `components.parameters`: `Page`, `PageSize`.
    - The path `/api/v1/health` (tag `system`).
11. `docs/socket-events.md`: headings "Connection", "Client → server events", "Server → client events", "Admin events", "Notification types". Mostly empty until B6.
12. `eslint.config.js` (flat config):
    - `@eslint/js` `recommended` with `globals.node`, CommonJS (`sourceType: 'commonjs'`);
    - for `tests/**`, add `globals.jest`;
    - ignore `coverage/`, `storage/`, `node_modules/`.

    Run `npm run lint` and fix every existing error without changing behaviour (unused variables and the like). If a fix would change behaviour, stop and report it.

13. `.env.example` at the project root: every key of Part C2 known so far, plus the DB keys, with empty secret values. Add the B2 keys with their defaults to `.env`.
14. `tests/helpers/api.js` (Part C11) and `tests/fakes/otpSender.js` and `tests/fakes/pushSender.js` (Part C10). They are used from B4 and B6 but created now.
15. `jest.config.js`: add `'src/lib/**/*.js', 'src/middleware/**/*.js', 'src/controllers/**/*.js', 'src/routes/**/*.js'` to `collectCoverageFrom`.
16. `code/backend/README.md`: what the backend is, how to install, `.env` keys (refer to `.env.example`), `npm run dev`, `npm test`, `npm run lint`, the API docs URL `http://localhost:3000/api/docs`, and the folder layout (Part C1).

**Testing** (`tests/api/b02.foundation.test.js`, `tests/api/b02.docs.test.js`)

- **Health:** `GET /api/v1/health` → 200, and `data.time` equals the fake clock's time. With a pool created with `{ port: 1 }` → 503 `SERVICE_UNAVAILABLE`.
- **Errors:**
  - `GET /api/v1/nope` → 404 `ROUTE_NOT_FOUND` in the error format.
  - A malformed JSON body to any POST route → 400 `BAD_JSON`. Use a test-only router built in the test file with `validate` and the real `errorHandler`.
  - The same test router with a zod schema → 422 `VALIDATION_FAILED`, with `details[0].path`.
  - A thrown plain `Error` → 500 `INTERNAL_ERROR` with message "Something went wrong" and no stack in the body.
  - `new AppError('NOPE')` throws a `TypeError`.
- **CORS:** origin `http://localhost:5173` → the response has `access-control-allow-origin`. Origin `http://evil.test` → it doesn't. No origin → the request succeeds.
- **Helmet:** the response has `x-content-type-options: nosniff`.
- **Phones:** `0791234567`, `962791234567`, `00962791234567`, `+962 79-123-4567` → `+962791234567`. `0761234567` and `079123456` → `null`.
- **Pagination:** `pageOf` of 21 rows with pageSize 20 gives 20 items and `hasMore: true`. `ammanDayRange('2026-12-01')` → `startUtc` `2026-11-30T21:00:00.000Z`.
- **Docs test** as in Part C11.
- **Commands:** `npx jest tests/api/b02`, `npm test`, `npm run lint`. Manual: `npm run dev`, then open `http://localhost:3000/api/docs` (the agent checks with `curl` that `/api/openapi.json` returns 200, then stops the server).

**Done when** all tests pass, lint shows 0 errors, the server starts and answers `/api/v1/health` against `ecoride`, and the docs page loads.

---

### Phase B3: Authentication core, roles and admin login

**Goal.** JWT sign and verify, the `requireUser`, `requireDriver` and `requireAdmin` middleware with audit of refused access, admin login, the admin's own password and sessions, the first Super Admin script, and the login rate limiter (FR04, NFR03, F20, F21, F39, F40).

**Prerequisites.** B2.

**Steps**

1. `npm install --save-exact jsonwebtoken@9.0.3 express-rate-limit@8.7.5`.
2. Generate two different secrets with `crypto.randomBytes(32).toString('hex')` and write them into `.env` as `JWT_USER_SECRET` and `JWT_ADMIN_SECRET` without printing them. Add the empty keys to `.env.example`. `loadAppConfig` requires both, at least 32 characters each, and different from each other.
3. `src/lib/tokens.js`:
   - `signUserToken(user)` returns `{ token, expiresAt }` (30 days); `signAdminToken(admin)` (8 hours).
   - `verifyUserToken(token)` and `verifyAdminToken(token)` return the payload or throw `UNAUTHENTICATED`. They check `typ`, and the algorithm is HS256 only.
4. `src/middleware/auth.js`: `requireUser`, `requireDriver({ allowSuspended = false })` and `requireAdmin(...roles)`, exactly as in Part C5. New codes: `ACCOUNT_NOT_VERIFIED` 403, `ACCOUNT_SUSPENDED` 403, `ACCOUNT_BANNED` 403, `ACCOUNT_DEACTIVATED` 403, `DRIVER_NOT_APPROVED` 403, `INVALID_CREDENTIALS` 401.
5. `src/middleware/rateLimits.js`: `makeLimiters(limits)` returns `{ otp, login }` (Part C5). `createApp` builds them from `deps.limits`, defaulting to `{ otp: 10, login: 20, windowMs: 900000 }`.
6. **Repository addition** `adminRepo.updatePassword(conn, id, passwordHash)`: `UPDATE admin SET password_hash = ?, token_version = token_version + 1 WHERE id = ?`, returns affectedRows.
7. `src/services/adminAuthService.js`, `src/controllers/admin/auth.controller.js` and `src/routes/admin/auth.routes.js`:

| Method and path               | Auth                   | Body                                              | Success                                                                       | Errors                                                                                                                                                                      |
| ----------------------------- | ---------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/admin/auth/login`      | public, `loginLimiter` | `{ username: 1–50, password: 1–72 }`              | 200 `{ data: { token, expiresAt, admin: { id, fullName, username, role } } }` | 401 `INVALID_CREDENTIALS` (unknown username or wrong password, same message "Wrong username or password"), 403 `ACCOUNT_DEACTIVATED` (right password, `is_active = 0`), 429 |
| GET `/admin/me`               | any admin              | —                                                 | 200 `{ data: admin }`                                                         | 401                                                                                                                                                                         |
| POST `/admin/me/password`     | any admin              | `{ currentPassword, newPassword: password rule }` | 200 `{ data: { token, expiresAt } }` (a new token; old tokens stop working)   | 422 `INVALID_PASSWORD` (wrong current password), 422 `VALIDATION_FAILED`                                                                                                    |
| POST `/admin/auth/logout-all` | any admin              | —                                                 | 204 (`bumpTokenVersion`)                                                      | 401                                                                                                                                                                         |

The admin's own password change and logout-all are recorded in the audit log (`change_own_password`, `logout_all`). Login is not recorded. 8. `scripts/create-super-admin.js`, with `package.json` script `"admin:create-super": "node scripts/create-super-admin.js"`:

- Usage: `npm run admin:create-super -- --db <ecoride|ecoride_test> --username <u> --full-name "<name>"`. The password is read from the environment variable `NEW_ADMIN_PASSWORD`, never from an argument, and must pass the password rule.
- It connects as the app user to the named database. It refuses (exit 1, "An active super admin already exists") when an active `super_admin` exists (FR04: "the first Super Admin is created at deployment").
- Otherwise it inserts the admin with `adminRepo.create`, prints "Created super admin <username> (id N)", and exits 0.

9. `docs/openapi.yaml`: the 4 endpoints, the tag `admin-auth`, the new codes. `README.md`: tokens, roles and the script.

**Testing** (`tests/api/b03.auth.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Admin login:**
  - `super` / `Test@1234` → 200 with role `super_admin`. Wrong password → 401. Unknown username → 401 with the same message.
  - `support_old` with the right password → 403 `ACCOUNT_DEACTIVATED`.
- **Admin tokens:**
  - The token works on `GET /admin/me`.
  - A token signed with an expiry in the past → 401. A token with a changed signature → 401. A user token on an admin route → 401.
  - After `logout-all` the old token → 401. After `adminRepo.setActive(…, false)` the old token → 401.
  - `POST /admin/me/password` with the wrong current password → 422 `INVALID_PASSWORD`. With the right one → 200 with a new token, and the old token → 401.
- **Roles:** a test-only router in the test file uses `requireAdmin('finance')` with the real middleware. Calling it with the `support` token → 403 `FORBIDDEN`, and `audit_log` has a new row `access_denied` with a reason containing the method and path.
- **Users:** a test-only router with `requireUser`:
  - user 4 → 200; user 9 (inactive) → 403 `ACCOUNT_NOT_VERIFIED`; user 6 (suspended, token signed with its current `tv`) → 403 `ACCOUNT_SUSPENDED`; user 7 → 403 `ACCOUNT_BANNED`; user 8 (deleted) → 401;
  - a token whose `tv` is lower than the row's → 401.
- **Drivers:** a test-only router with `requireDriver()`: user 1 → 200, user 3 → 403 `DRIVER_NOT_APPROVED`, user 6 with `allowSuspended` → still 403 `ACCOUNT_SUSPENDED` (the account itself is suspended).
- **Login rate limit:** with `limits.login = 3`, the 4th admin login from the same IP → 429 `RATE_LIMITED`.
- **Script:**
  - Run with `--db ecoride_test` and `NEW_ADMIN_PASSWORD=Strong123` → exit 1 (seed `super` is active).
  - Set `super` inactive in the test, run again → exit 0, and the new admin can log in.
- `npm test` and `npm run lint` pass.

**Done when** all of the above pass and the docs test passes.

---

### Phase B4: OTP service

**Goal.** Generate, send and verify one-time codes with every NFR03 rule. The sender is pluggable: `console` for local development and the approved fake in tests. The real WhatsApp sender comes in B27 (F16, F25, F27).

**Prerequisites.** B3.

**Steps**

1. `.env`: add `OTP_TRANSPORT=console` (and the key to `.env.example`). `loadAppConfig` throws "OTP_TRANSPORT=console is not allowed in production" when `NODE_ENV=production` and the transport is `console`. It accepts `whatsapp` only after B27; until then, `whatsapp` throws "WhatsApp sender not built yet (B27)".
2. `src/integrations/otp/console.js`: `send({ phone, code, purpose })` logs at warn level `"[OTP] <phone> <purpose> <code>"` with a logger whose redaction is turned off for this line, and resolves. `src/integrations/otp/index.js`: `createOtpSender(config, logger)`.
3. **Repository addition** `otpRepo.findActiveForUpdate(conn, phone, purpose, now)`: the same as `findActive` with `FOR UPDATE`.
4. `src/services/otpService.js`, created with `{ pool, otpSender }`:
   - **`request({ phone, purpose, now })`.** In one transaction:
     - `lastCreatedAt(phone)` is less than 60 s ago → 429 `OTP_RESEND_TOO_SOON` with `details.retryAfterSec`.
     - `countSince(phone, now − 15 min) >= 3` → 429 `OTP_LIMIT_15MIN`.
     - `countSince(phone, now − 24 h) >= 5` → 429 `OTP_LIMIT_DAY`. The limit is per phone across all purposes, and the day is a rolling 24 hours (F27).
     - Otherwise generate the code `String(crypto.randomInt(0, 100000)).padStart(5, '0')`, hash it with bcrypt cost 10, and insert it with `otpRepo.insert`.

     **After commit**, `await otpSender.send({ phone, code, purpose })`. If that throws → 503 `OTP_SEND_FAILED`; the row stays and counts toward the limits. Returns `{ resendAfterSec: 60 }`.

   - **`verify({ phone, purpose, code, now })`.** In one transaction:
     - `findActiveForUpdate`; none → 422 `OTP_INVALID_OR_EXPIRED`.
     - `bcrypt.compare` fails → `incrementAttempts`. If attempts are now 5 → 422 `OTP_TOO_MANY_ATTEMPTS` ("Request a new code"); otherwise 422 `OTP_INVALID_OR_EXPIRED` with `details.attemptsLeft`.
     - Success → `consume(id, now)` (O3) and return `true`.

     The caller does its own work in a later transaction, which is acceptable because the code is already used up.

5. New codes: `OTP_RESEND_TOO_SOON` 429, `OTP_LIMIT_15MIN` 429, `OTP_LIMIT_DAY` 429, `OTP_SEND_FAILED` 503, `OTP_INVALID_OR_EXPIRED` 422, `OTP_TOO_MANY_ATTEMPTS` 422.
6. `deps.otpSender` is added in `createApp` and `server.js`. There are no endpoints in this phase.

**Testing** (`tests/api/b04.otp.test.js`; service-level with `fakeClock` and the fake sender, on the test pool; clean up with `rebuildTestDb()` in `afterAll`)

- **Requesting:**
  - A request sends one message with a 5-digit code. The stored `code_hash` is not the code, and `bcrypt.compare` matches.
  - A second request at +59 s → `OTP_RESEND_TOO_SOON` with `retryAfterSec` 1. At +60 s → OK.
  - Three requests at 0, 60 and 120 s, then a fourth at 180 s → `OTP_LIMIT_15MIN`.
  - Codes spaced 16 minutes apart: the 6th within 24 hours → `OTP_LIMIT_DAY`. At 24 h + 1 s after the first → allowed.
  - A sender that throws → `OTP_SEND_FAILED`, and the row exists.
- **Verifying:**
  - The right code → `true`. The same code again → `OTP_INVALID_OR_EXPIRED`.
  - At +5 min + 1 s → `OTP_INVALID_OR_EXPIRED`.
  - 4 wrong codes give `attemptsLeft` 4, 3, 2, 1. The 5th wrong code → `OTP_TOO_MANY_ATTEMPTS`, and then the right code → `OTP_INVALID_OR_EXPIRED`.
  - A used code still counts toward the 15-minute limit.
- **Config:** `loadAppConfig({ ...env, NODE_ENV: 'production', OTP_TRANSPORT: 'console' })` throws.

**Done when** all tests pass, lint and docs pass, and `README.md` explains that in development the codes appear in the server log.

---

### Phase B5: User registration and login flows

**Goal.** UC-01 Register, UC-02 Login (lockout, unlock, forgot password), logout and logout everywhere (FR06, NFR03, F28, F29).

**Prerequisites.** B4.

**Steps**

1. `src/serializers/user.js` `toMe(row, { driverProfile, rating, balances })` returns:

   ```json
   {
     "id": 4,
     "fullName": "Khaled Mansour",
     "phone": "+962791000004",
     "photoUrl": null,
     "status": "active",
     "lastMode": "passenger",
     "driver": null,
     "wallet": { "balance": "16.30", "held": "3.00", "available": "13.30" },
     "rating": {
       "asDriver": { "average": null, "count": 0 },
       "asPassenger": { "average": null, "count": 0 }
     },
     "createdAt": "2026-09-02T09:30:00.000Z"
   }
   ```

   - `driver` is `null` or `{ status, vehicle: { plateNumber, model, color, type, seatCapacity }, reverificationDate, pendingVehicleChange: bool }`.
   - `photoUrl` is `/api/v1/users/<id>/photo` when `photo_path` is set.
   - `rating` comes from `ratingRepo.ratingSummary`.

2. `src/services/authService.js`, `controllers/auth.controller.js` and `routes/auth.routes.js`. All endpoints are public except the two logouts. The `otpLimiter` applies to every endpoint that sends a code, and the `loginLimiter` to login.

| Method and path              | Body                                                             | Success                                                                                       | Errors                                                                                                                                                                                               |
| ---------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST `/auth/register`        | `{ fullName: 2–100 trimmed, phone, password }`                   | 202 `{ data: { phone, otpSent: true, resendAfterSec: 60 } }`                                  | 409 `PHONE_ALREADY_REGISTERED` (an account with that phone that is not `inactive`), OTP errors                                                                                                       |
| POST `/auth/register/verify` | `{ phone, code: ^\d{5}$ }`                                       | 201 `{ data: { token, expiresAt, user } }`                                                    | 422 `OTP_INVALID_OR_EXPIRED` (also when no inactive user has that phone), `OTP_TOO_MANY_ATTEMPTS`                                                                                                    |
| POST `/auth/otp/resend`      | `{ phone, purpose: register \| password_reset \| login_unlock }` | 202 `{ data: { resendAfterSec } }`                                                            | 422 `NOTHING_TO_VERIFY` (purpose `register` and no inactive user with that phone), OTP errors                                                                                                        |
| POST `/auth/login`           | `{ phone, password: 1–72 }`                                      | 200 `{ data: { token, expiresAt, user } }`                                                    | 401 `INVALID_CREDENTIALS` (`details.attemptsLeft` when the account exists), 423 `LOGIN_LOCKED` (`details: { otpRequired: true }`), 403 `ACCOUNT_NOT_VERIFIED`, `ACCOUNT_SUSPENDED`, `ACCOUNT_BANNED` |
| POST `/auth/login/unlock`    | `{ phone, code }`                                                | 204                                                                                           | OTP errors                                                                                                                                                                                           |
| POST `/auth/password/forgot` | `{ phone }`                                                      | 202 `{ data: { resendAfterSec: 60 } }` always (F29)                                           | 429 only                                                                                                                                                                                             |
| POST `/auth/password/reset`  | `{ phone, code, newPassword }`                                   | 204                                                                                           | OTP errors                                                                                                                                                                                           |
| POST `/auth/logout`          | user token                                                       | 204: `device_token` set to NULL                                                               | 401                                                                                                                                                                                                  |
| POST `/auth/logout-all`      | user token                                                       | 204: `bumpTokenVersion`, `device_token` NULL, sockets disconnected (from B6; in B5 just bump) | 401                                                                                                                                                                                                  |

3. **Rules**
   - **Register:** if `findByPhone` finds an active, suspended or banned account → 409. Otherwise, in a transaction, `createInactive` with the bcrypt hash (an inactive row is reused), then `otpService.request(purpose 'register')`.
   - **Verify:** `otpService.verify` first. Then, in a transaction, find the inactive user and `activate`. Return a token for a user with status `active`.
   - **Login** (UC-02):
     - No user, or `deleted` → 401, with no `attemptsLeft`.
     - `failed_logins >= LOGIN_MAX_FAILS (5)` → 423, checked before the password.
     - Wrong password → `incrementFailedLogins`. If the new count is ≥ 5 → 423; otherwise 401 with `attemptsLeft = 5 − count`.
     - Right password → `inactive`: 403 `ACCOUNT_NOT_VERIFIED`; `suspended`: 403 `ACCOUNT_SUSPENDED`; `banned`: 403 `ACCOUNT_BANNED`, with message "This account has been banned." (UC-02 3c).
     - `active` → `resetFailedLogins` and a token. `user.lastMode` tells the app which home screen to open.
   - **Unlock:** the client first calls `/auth/otp/resend` with purpose `login_unlock` (F28; a code is sent only if the account is active, F29). Then `/auth/login/unlock` verifies the code and calls `resetFailedLogins`.
   - **Forgot password:** the code is sent only when an active account has that phone; the answer is always 202. **Reset:** verify, then `updatePassword` (which bumps `token_version`), then `resetFailedLogins`.
4. New codes: `PHONE_ALREADY_REGISTERED` 409, `NOTHING_TO_VERIFY` 422, `LOGIN_LOCKED` 423, `INVALID_PASSWORD` 422 (from B3).
5. OpenAPI, with request and response examples for each endpoint; tag `auth`.

**Testing** (`tests/api/b05.auth-flows.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Registration:**
  - Register `0790000111` → 202. The fake sender has the code for `+962790000111`. Verify → 201 with a token, and `GET /admin/me` with it → 401 (wrong type).
  - Register the phone of user 4 → 409. Register Lina's phone (inactive) with a new name → 202, and the row is updated, not duplicated.
  - Invalid phone `12345` → 422 with path `phone`. Password `abcdefgh` → 422.
- **Login:**
  - Login as 4 → 200 with `user.wallet.available` "13.30".
  - 5 wrong passwords → 401 ×4 (`attemptsLeft` 4…1), then 423. The right password → still 423.
  - `otp/resend` with purpose `login_unlock` → 202, then unlock with the code → 204, then login → 200.
  - Login as 7 with the right password → 403 `ACCOUNT_BANNED`. Login as 9 → 403 `ACCOUNT_NOT_VERIFIED`.
- **Password reset:** forgot → reset with a new password. The old token → 401, and login with the new password → 200. Forgot for an unknown phone → 202 and nothing is sent.
- **OTP limit:** with `limits.otp = 2`, the 3rd OTP-sending request from the same IP → 429.
- **Logout:** `logout` clears the device token. `logout-all` → the old token → 401.

**Done when** all tests pass, docs and lint pass, and the flows are listed in `README.md`.

---

### Phase B6: Real time and notifications

**Goal.** The Socket.io server with JWT authentication and rooms, and the notifier that sends FCM pushes (bilingual, with retries) and socket events. This is the base for FR11, UC-11, NFR02 and the admin dashboard alerts (F13, F15, F42, F49).

**Prerequisites.** B5 and M5.

**Steps**

1. `npm install --save-exact socket.io@4.8.4 firebase-admin@14.5.1` and `npm install --save-exact --save-dev socket.io-client@4.8.4`.
2. `src/integrations/push/fcm.js` `createFcmSender({ serviceAccountPath })`:
   - Use `const { initializeApp, cert } = require('firebase-admin/app')` and `const { getMessaging } = require('firebase-admin/messaging')`. Don't use `require('firebase-admin').credential`; it doesn't exist in version 14 (F42).
   - `send({ token, title, body, data })` calls `getMessaging(app).send({ token, notification: { title, body }, data, android: { priority: 'high' }, apns: { headers: { 'apns-priority': '10' } } })`.
   - `sendMany(messages)` uses `sendEach` in chunks of 500 and returns a result per message.
   - `dryRun()` calls `send({ topic: 'ecoride-credential-check', notification: { title: 't', body: 'b' } }, true)`.
3. `src/notifications/catalog.js`: `TYPES = { TYPE: { en: p => '...', ar: p => '...' } }`, the single list of user notification types. Every phase that adds a type adds it here and in `socket-events.md`. B6 adds `TEST_NOTIFICATION` ("Test notification" · "إشعار تجريبي"). `render(type, params)` returns `{ title: 'EcoRide', body: en + ' · ' + ar, data }`, where every `data` value is a string.
4. `src/notifications/notifier.js` `createNotifier({ pool, io, pushSender, logger, retryDelays = [1000, 5000, 30000], sendTimeoutMs = 5000 })`, with `dispatch(items)`, which returns a promise that resolves once each first attempt has finished:
   - **`to: 'user'`:**
     - emit `notification` `{ type, params, at }` to the room `user:<id>`;
     - read `device_token`; if set, send a push. On failure, retry after each delay with `setTimeout(...).unref()`. When the retries are used up, log the failure (no secrets).
     - `messaging/registration-token-not-registered` and `messaging/invalid-registration-token` → **repository addition** `userRepo.clearDeviceTokenIf(conn, id, token)` (`UPDATE user SET device_token = NULL WHERE id = ? AND device_token = ?`), with no retry.
   - **`to: 'admins'`:** emit `event` with `payload` to `admin:<role>` for each role.
   - **`to: 'room'`:** emit to that room.
   - **`to: 'disconnect'`:** `io.in('user:<id>' | 'admin-user:<id>').disconnectSockets(true)`.
5. `src/sockets/events.js`:
   - Client → server: `RIDE_JOIN 'ride:join'`, `RIDE_LEAVE 'ride:leave'`, `LOCATION_UPDATE 'location:update'` (B18).
   - Server → client: `NOTIFICATION 'notification'`, `RIDE_LOCATION 'ride:location'` (B18), `RIDE_UPDATED 'ride:updated'`, `BOOKING_UPDATED 'booking:updated'`, `CHAT_MESSAGE 'chat:message'` (B21).
   - Admin: `ADMIN_COUNTS 'admin:counts'` (B25), `ADMIN_VERIFICATION_ITEM`, `ADMIN_TOPUP`, `ADMIN_WITHDRAWAL`, `ADMIN_TICKET`, `ADMIN_SOS`, `ADMIN_FLAG`. Their names (`'admin:verification_item'` and so on) are defined now and used from the phases named in `socket-events.md`.
6. `src/sockets/index.js` `attachSockets(httpServer, deps)` returns `io`:
   - `new Server(httpServer, { path: '/socket.io', cors: { origin: deps.config.corsOrigins } })`.
   - The `io.use` middleware reads `socket.handshake.auth.token` and tries the user check, then the admin check (the same rules as Part C5, refactored into `auth.js` as the functions `authenticateUserToken` and `authenticateAdminToken`). On failure it calls `next(new Error('UNAUTHENTICATED'))`.
   - On connection: a user joins `user:<id>`. An admin joins `admin:<role>`, `admin:all` and `admin-user:<id>`.
   - `ride:join` `{ rideId }` with an ack: allowed for the ride's driver, or a passenger with a booking on it in `accepted` or `on_board` → join `ride:<id>` and ack `{ ok: true }`. Otherwise ack `{ ok: false, error: 'FORBIDDEN' }`.
   - `ride:leave` leaves the room.
7. `server.js`: create `pushSender = createFcmSender(...)`, the `httpServer`, `io = attachSockets(httpServer, deps)` and `deps.notifier`. In `createApp` for tests, `deps.notifier` uses the fake push sender and an `io`, or a stub with `in()` and `emit()` when the test doesn't start sockets.
8. The B5 logout-all adds the item `{ to: 'disconnect', userId }`. The B3 admin logout-all and password change add `{ to: 'disconnect', adminId }`.
9. `scripts/smoke-fcm.js` with `"smoke:fcm": "node scripts/smoke-fcm.js"`: runs `dryRun()` with the real credentials and prints "FCM dry run OK (credentials valid, nothing delivered)", or the error code and exit 1.
10. `docs/socket-events.md`:
    - Connection: the URL, `auth.token`, the rooms.
    - Every event: direction, payload example and who receives it.
    - The notification type table: type, when it is sent, params, the English and Arabic text.
    - A note for the app team: register the native FCM device token from `getDevicePushTokenAsync()`, not an Expo push token (F42).

**Testing** (`tests/api/b06.realtime.test.js`: a real `http` server on port 0 with `attachSockets`, `socket.io-client`, and the fake push sender with `retryDelays: [0, 0, 0]`)

- **Connecting:** without a token → `connect_error` with message `UNAUTHENTICATED`. With a revoked token (tv too low) → `UNAUTHENTICATED`.
- **User events:** user 4 connects and receives `notification` `{ type: 'TEST_NOTIFICATION' }` after `dispatch`.
- **Push:**
  - With `device_token` set to `tok-4`, the fake push sender received one message with body `"Test notification · إشعار تجريبي"`, and every `data` value is a string.
  - `failNext('messaging/registration-token-not-registered')` → the token is cleared in the database.
  - `failNext('messaging/internal-error')` three times → 4 attempts in total, then a logged failure, and the token is kept.
- **Admin events:** the `finance` admin socket receives an admin event sent to `['finance']`, and the `support` socket does not.
- **Rides:** `ride:join` for ride 4 by user 1 (driver) → ok, by user 4 (accepted booking 5) → ok, by user 3 → `FORBIDDEN`.
- **Disconnect:** `dispatch({ to: 'disconnect', userId: 4 })` → the client gets `disconnect`.
- **Catalog:** every type has `en` and `ar`, and rendering with sample params leaves no `{` or `undefined` in the text.
- **Docs test:** every event and type is documented.
- **Manual:** `npm run smoke:fcm` → "FCM dry run OK". The agent runs it and shows the output in the report.

**Done when** all tests pass, the FCM smoke check passes with the real credentials, and docs and lint pass.

---

### Phase B7: Profile and account management

**Goal.** UC-07 Manage Profile, UC-23 Delete Account, FR25 phone change, device tokens and mode switch, and public profiles with ratings (FR06, FR19 display, F12, F47).

**Prerequisites.** B6.

**Steps**

1. `npm install --save-exact multer@2.5.0`. Add `UPLOAD_DIR=` to `.env.example` and the line `code/backend/storage/` to the root `.gitignore`.
2. `src/lib/files.js` and `src/middleware/upload.js`, as in Part C7. `upload.single(field, ['jpeg', 'png'])` and `upload.fields([{ name, types, required }])` run multer and then the signature check. New code: `FILE_MISSING` 404, `FILE_REQUIRED` 422.
3. **Repository additions:**
   - `driverRepo.releasePlate(conn, userId)`: `UPDATE driver_profile SET plate_number = CONCAT('DEL-', user_id), pending_vehicle = NULL WHERE user_id = ?` (F12).
   - `ratingRepo.reviewsForUser(conn, userId, { limit = 20 })`: the latest `review_for_driver` on rides the user drove and `review_for_passenger` on the user's bookings, each with `{ rating, review, role: 'driver' | 'passenger', at: completed_at }`, only where the review is not null, newest first.
   - `bookingRepo.liveIdsForPassenger(conn, userId)`: ids with status `pending`, `accepted` or `on_board`.
   - `rideRepo.activeIdsForDriver(conn, userId)`: ids with status `available`, `full` or `in_progress`.
4. `src/services/profileService.js`, `src/services/accountService.js`, `controllers/me.controller.js`, `routes/me.routes.js` and `routes/users.routes.js`:

| Method and path           | Auth               | Body                                    | Success                                                                                                                                                                          | Errors                                                                                                                          |
| ------------------------- | ------------------ | --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| GET `/me`                 | user               | —                                       | 200 `toMe`                                                                                                                                                                       |                                                                                                                                 |
| PATCH `/me`               | user               | `{ fullName: 2–100 }`                   | 200 `toMe`                                                                                                                                                                       | 422                                                                                                                             |
| PUT `/me/photo`           | user               | multipart `photo` (JPEG or PNG, ≤ 5 MB) | 200 `{ data: { photoUrl } }`; the old file is removed after commit                                                                                                               | 413, 415, 422 `FILE_REQUIRED`                                                                                                   |
| DELETE `/me/photo`        | user               | —                                       | 204                                                                                                                                                                              |                                                                                                                                 |
| GET `/users/:id/photo`    | user or admin      | —                                       | 200 image (`Content-Type` from the extension, `Cache-Control: private, max-age=300`)                                                                                             | 404 `NOT_FOUND` (no photo or deleted user), 404 `FILE_MISSING`                                                                  |
| GET `/users/:id/profile`  | user or admin      | —                                       | 200 `{ data: { id, fullName, photoUrl, rating, reviews: [≤ 20], isDriver, vehicle: { model, color, type } \| null } }`. Never the phone (F47); vehicle only for approved drivers | 404 (missing or deleted)                                                                                                        |
| PATCH `/me/mode`          | user               | `{ mode: passenger \| driver }`         | 200 `toMe`                                                                                                                                                                       | 403 `DRIVER_NOT_APPROVED` (driver mode needs `driver_status` approved or suspended)                                             |
| PUT `/me/device-token`    | user               | `{ token: 1–255 }`                      | 204                                                                                                                                                                              |                                                                                                                                 |
| DELETE `/me/device-token` | user               | —                                       | 204                                                                                                                                                                              |                                                                                                                                 |
| POST `/me/phone/otp`      | user, `otpLimiter` | `{ newPhone, password }`                | 202                                                                                                                                                                              | 422 `INVALID_PASSWORD`, 409 `PHONE_ALREADY_REGISTERED`, 422 `SAME_PHONE`, OTP errors                                            |
| POST `/me/phone`          | user               | `{ newPhone, code }`                    | 200 `{ data: { token, expiresAt, user } }` (`changePhone` bumps `token_version`; sockets disconnected)                                                                           | OTP errors, 409 `PHONE_ALREADY_REGISTERED` (taken meanwhile)                                                                    |
| POST `/me/deletion/otp`   | user, `otpLimiter` | `{ password }`                          | 202 (code to the current phone, purpose `account_deletion`)                                                                                                                      | 422 `INVALID_PASSWORD`, OTP errors                                                                                              |
| DELETE `/me`              | user               | `{ code }`                              | 204                                                                                                                                                                              | 409 `ACCOUNT_HAS_ACTIVE_ITEMS` (`details: { bookingIds, rideIds }`), 409 `NEGATIVE_BALANCE`, 409 `WALLET_NOT_EMPTY`, OTP errors |

5. **Deleting an account (UC-23, FR25):**
   1. In a transaction, `SELECT … FOR UPDATE` the user row.
   2. Live bookings or active rides → 409 `ACCOUNT_HAS_ACTIVE_ITEMS`. `wallet_balance < 0` → `NEGATIVE_BALANCE` ("Top up to clear your balance first"). Balance > 0 or `held_balance > 0` → `WALLET_NOT_EMPTY` ("Withdraw your balance first", UC-21). The checks run **before** the code, so the code is not used up when a check fails.
   3. Commit, then `otpService.verify(account_deletion)`.
   4. In a new transaction, run the checks again, then `userRepo.anonymize` (0 rows → 409 `WALLET_NOT_EMPTY`), then `driverRepo.releasePlate` if a profile exists.
   5. After commit, remove the photo file and dispatch `{ to: 'disconnect', userId }`.
6. Phone change: `newPhone` must differ from the current one (`SAME_PHONE`) and must not belong to any account. The code is sent to `newPhone` with purpose `phone_change`.

**Testing** (`tests/api/b07.profile.test.js`; temp `UPLOAD_DIR`; calls `rebuildTestDb()` in `afterAll`)

- **Profile:** `GET /me` for user 1 has `driver.status` "approved". `PATCH /me` changes the name.
- **Photo:**
  - A real 1×1 PNG → 200, and the file exists under `photos/<id>/`.
  - A `.png` whose bytes are text → 415. A 6 MB buffer → 413. No file → 422 `FILE_REQUIRED`.
  - User 3 downloads user 4's photo → 200. `DELETE /me/photo` → the file is gone.
- **Public profile:** `/users/1/profile` has `rating.asDriver` average 4.5 from 2 ratings (seed bookings 1 and 2), and the review "Great ride, very clean car". The body has no `phone` key.
- **Mode:** user 3 → driver mode → 403. User 1 → 200 and `last_mode` is `driver`.
- **Device token:** set it, then clear it.
- **Phone change:** user 3 → `+962790000222` with the right password. Verify → a new token works, the old one → 401, and the phone is changed. To user 4's phone → 409. Wrong password → 422.
- **Deletion:**
  - User 4 (live booking 5) → 409 `ACCOUNT_HAS_ACTIVE_ITEMS` with `bookingIds` [5], and the code is not used.
  - User 10 (balance 0, rejected driver profile): OTP, then delete → 204. The row is `deleted` with name and phone NULL, the plate is `DEL-10`, and login → 401. Registering `+962791000010` again → 202.
  - A new user with balance 5.00 (set up with `walletRepo.post`) → 409 `WALLET_NOT_EMPTY`.
- `npm test` and lint pass.

**Done when** all tests pass and OpenAPI documents the multipart bodies.

---

### Phase B8: Driver onboarding (user side)

**Goal.** UC-15 Apply to Become a Driver, with resubmission after rejection, licence renewal (UC-15 1a) and vehicle change (UC-15 1b) (FR01, FR13, F24, F30, F45).

**Prerequisites.** B7.

**Steps**

1. **Validation** (`src/services/driverOnboardingService.js`):
   - `plateNumber`: trimmed and upper-cased, `^[0-9A-Z-]{1,15}$`.
   - `vehicleModel`: 1–60. `vehicleColor`: 1–30.
   - `vehicleType`: `electric` or `hybrid` (X4: Electric or Hybrid only).
   - `seatCapacity`: an integer 2–9 (F30).
   - `drivingLicenceExpiry` and `vehicleLicenceExpiry`: `YYYY-MM-DD`, after today's Jordan date, otherwise 422 `DOCUMENT_EXPIRED`.
   - `acceptTerms`: must be the string `"true"` (multipart) or `true`, otherwise 422 `TERMS_NOT_ACCEPTED`. It is not stored.

   Multipart text fields arrive as strings, so convert them before zod.

2. **Files:** `drivingLicence`, `vehicleLicence` and `insurance`, each JPEG, PNG or PDF, ≤ 5 MB, saved as kind `documents`.
3. **Item kinds** (used by B8 and B9; `driverOnboardingService.itemKind(profile, pendingDocs)`):
   - `application`: `driver_status = 'pending'`.
   - `vehicle_change`: `pending_vehicle IS NOT NULL`.
   - `renewal`: the driver is approved or suspended, has no pending vehicle change, and has pending licence documents.

   A renewal and a vehicle change can't both be pending (F45).

4. Endpoints (`controllers/driver.controller.js`, `routes/driver.routes.js`; all need `requireUser`):

| Method and path               | Body                                                                                                                                                                                                        | Success                                                                                                                                                                                                                                           | Errors                                                                                                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/driver/profile`         | —                                                                                                                                                                                                           | 200 `{ data: { status, vehicle, pendingVehicle, reverificationDate, pendingItem: 'application' \| 'renewal' \| 'vehicle_change' \| null, documents: [{ id, type, status, expiryDate, rejectReason, submittedAt }] } }` (newest first, at most 20) | 404 `NOT_A_DRIVER`                                                                                                                                                      |
| POST `/driver/application`    | multipart: `plateNumber, vehicleModel, vehicleColor, vehicleType, seatCapacity, drivingLicenceExpiry, vehicleLicenceExpiry, acceptTerms` + files `drivingLicence, vehicleLicence, insurance` (all required) | 201 `{ data: <driver profile as GET> }`                                                                                                                                                                                                           | 409 `ALREADY_APPLIED` (profile pending, approved or suspended), 409 `PLATE_ALREADY_REGISTERED`, 422 `DOCUMENT_EXPIRED`, `TERMS_NOT_ACCEPTED`, `FILE_REQUIRED`, 413, 415 |
| POST `/driver/renewal`        | multipart: any of (`drivingLicence` + `drivingLicenceExpiry`), (`vehicleLicence` + `vehicleLicenceExpiry`); at least one pair                                                                               | 201 profile                                                                                                                                                                                                                                       | 403 `DRIVER_NOT_APPROVED` (needs approved or suspended), 409 `RENEWAL_ALREADY_PENDING`, 409 `VEHICLE_CHANGE_PENDING`, 422 `DOCUMENT_EXPIRED`, `FILE_REQUIRED`           |
| POST `/driver/vehicle-change` | multipart: `plateNumber, vehicleModel, vehicleColor, vehicleType, seatCapacity, vehicleLicenceExpiry` + files `vehicleLicence, insurance`                                                                   | 201 profile                                                                                                                                                                                                                                       | 403 `DRIVER_NOT_APPROVED` (approved only), 409 `VEHICLE_CHANGE_PENDING`, 409 `RENEWAL_ALREADY_PENDING`, 409 `PLATE_ALREADY_REGISTERED`                                  |

5. **Transactions**
   - **Application:**
     1. Save the files.
     2. Then `withTransaction`: `SELECT … FOR UPDATE` the user's `driver_profile`.
        - No profile → `driverRepo.plateInUse(plate, userId)` → 409 if true, then `applyAsDriver` (a duplicate plate also gives `CONFLICT` → 409 `PLATE_ALREADY_REGISTERED`).
        - Profile with status `rejected` → `plateInUse`, then `resubmit`.
        - Otherwise → 409 `ALREADY_APPLIED`.
     3. Insert the 3 documents (`documentRepo.insert`, insurance with `expiryDate: null`, `now`).
     4. On any error, remove the saved files and rethrow.
     5. After commit, send the admin alert `{ to: 'admins', roles: ['verification'], event: 'admin:verification_item', payload: { driverId, kind: 'application' } }` (FR01: "the Verification admin is notified").
   - **Renewal:** status approved or suspended. Any pending `driving_licence` or `vehicle_licence` document → 409 `RENEWAL_ALREADY_PENDING`. `pending_vehicle` not null → 409 `VEHICLE_CHANGE_PENDING`. Insert the given licences as pending, then the admin alert with kind `renewal`.
   - **Vehicle change:** status approved. A pending licence document → 409 `RENEWAL_ALREADY_PENDING`. Then `plateInUse(newPlate, userId)` → 409. Then `requestVehicleChange` (0 rows → 409 `VEHICLE_CHANGE_PENDING`). Insert the `vehicle_licence` and `insurance` documents as pending, then the admin alert with kind `vehicle_change`. While the change is pending, `rideRepo.create` already refuses rides (UC-15 1b).
6. `src/serializers/driver.js`. OpenAPI (tag `driver`), with multipart schemas. The `ADMIN_VERIFICATION_ITEM` event documented.

**Testing** (`tests/api/b08.onboarding.test.js`; temp `UPLOAD_DIR`; calls `rebuildTestDb()` in `afterAll`)

- **Application:**
  - Sara (3) applies with valid fields and 3 small PNG or PDF files → 201, status `pending`, 3 pending documents, and the files exist. The admin socket stub got `admin:verification_item`.
  - Khaled applies with plate `12-34567` (Layla's) → 409 `PLATE_ALREADY_REGISTERED`. No profile row, no document rows, and no files are left in `UPLOAD_DIR/documents/4`.
  - Plate `34-56789` (inside Omar's `pending_vehicle`) → 409.
  - Sara applies again → 409 `ALREADY_APPLIED`.
  - Yousef (10, rejected) applies → 201, and the status becomes `pending` again.
  - Expiry yesterday → 422 `DOCUMENT_EXPIRED`. No `insurance` file → 422 `FILE_REQUIRED`. `acceptTerms=false` → 422 `TERMS_NOT_ACCEPTED`. `vehicleType=petrol` → 422.
- **Renewal:** Layla (1) renews her driving licence → 201 and a pending document. A second renewal → 409 `RENEWAL_ALREADY_PENDING`. A vehicle change by Layla now → 409 `RENEWAL_ALREADY_PENDING`.
- **Vehicle change:** Omar (2) → 409 `VEHICLE_CHANGE_PENDING`. Nour (5, pending application) → 403 `DRIVER_NOT_APPROVED`.
- **Profile:** `GET /driver/profile` for Omar shows `pendingItem` "vehicle_change". For Sara before applying → 404 `NOT_A_DRIVER`.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B9: Driver verification (admin)

**Goal.** UC-18 Verify Documents for the Verification admin: one queue of applications, renewals and vehicle changes, approval and rejection of whole items, re-verification dates, notifications and audit (FR01, FR04, F23, F24, F45).

**Prerequisites.** B8.

**Steps**

1. **Repository additions:**
   - `documentRepo.pendingForDriver(conn, driverId)`: pending documents of one driver, with `file_path`, oldest first.
   - `documentRepo.historyForDriver(conn, driverId)`: all documents, newest first.
2. **Reason codes** (`src/config/reasonCodes.js`, a new file): `VERIFICATION_REJECT = ['DOCUMENT_UNREADABLE', 'DOCUMENT_EXPIRED', 'DETAILS_MISMATCH', 'NOT_ELECTRIC_OR_HYBRID', 'INSURANCE_INVALID', 'OTHER']` (F14). The stored `reject_reason` is `"<CODE>: <note>"`, cut to 255 characters. The note is 0–200 characters and required when the code is `OTHER`.
3. New notification types in the catalog (with Arabic):
   - `DRIVER_APPROVED`: "Your driver application was approved" · "تمت الموافقة على طلبك لتصبح سائقًا"
   - `DRIVER_REJECTED`: "Your driver application was rejected: {reason}" · "تم رفض طلبك لتصبح سائقًا: {reason}"
   - `RENEWAL_APPROVED`: "Your renewed documents were approved" · "تمت الموافقة على وثائقك المجددة"
   - `RENEWAL_REJECTED`: "Your renewed documents were rejected: {reason}" · "تم رفض وثائقك المجددة: {reason}"
   - `VEHICLE_CHANGE_APPROVED`: "Your new vehicle was approved" · "تمت الموافقة على مركبتك الجديدة"
   - `VEHICLE_CHANGE_REJECTED`: "Your vehicle change was rejected: {reason}" · "تم رفض تغيير المركبة: {reason}"
4. `src/services/verificationService.js`, `controllers/admin/verification.controller.js` and `routes/admin/verification.routes.js`. Every endpoint needs `requireAdmin('verification')`.

| Method and path                                    | Body                   | Success                                                                                                                                                                                                                                                | Errors                                                                                                          |
| -------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| GET `/admin/verification/items`                    | query `page, pageSize` | 200 list of `{ driverId, kind, submittedAt (oldest pending doc), driver: { fullName, phone }, driverStatus, vehicle, pendingVehicle, documents: [{ id, type, expiryDate, submittedAt, fileUrl: '/api/v1/admin/documents/<id>/file' }] }`, oldest first |                                                                                                                 |
| GET `/admin/verification/items/:driverId`          | —                      | 200 the same item plus `history` (all documents with status and reject reason)                                                                                                                                                                         | 404 `NOT_FOUND` (no pending item)                                                                               |
| GET `/admin/documents/:id/file`                    | —                      | 200 file stream (`Content-Type` from the extension)                                                                                                                                                                                                    | 404 `NOT_FOUND`, 404 `FILE_MISSING` (seed documents have no real file)                                          |
| POST `/admin/verification/items/:driverId/approve` | `{ note?: 0–200 }`     | 200 `{ data: { driverId, kind, driverStatus, reverificationDate } }`                                                                                                                                                                                   | 404, 409 `ITEM_CHANGED` (no pending documents any more), 409 `PLATE_ALREADY_REGISTERED`, 422 `DOCUMENT_EXPIRED` |
| POST `/admin/verification/items/:driverId/reject`  | `{ reasonCode, note }` | 200 `{ data: { driverId, kind, driverStatus } }`                                                                                                                                                                                                       | 404, 422 `VALIDATION_FAILED` (`OTHER` without a note)                                                           |

5. **Approve, in one transaction:**
   1. `SELECT … FROM driver_profile WHERE user_id = ? FOR UPDATE`, then `pendingForDriver`. None → 409 `ITEM_CHANGED`. Work out the kind.
   2. For each pending document, `documentRepo.approve(id, adminId)`. This recalculates `reverification_date` when a licence is approved.
   3. Then, by kind:
      - **application:** read `latestApprovedExpiries`. If `reverificationDate` is null (a licence is missing) → 409 `ITEM_CHANGED`. If it is before today's Jordan date → 422 `DOCUMENT_EXPIRED`. Then `setDriverStatus('approved')`. Audit `approve_driver`, target `driver` / driverId. Notify `DRIVER_APPROVED`.
      - **renewal:** if `driver_status = 'suspended'` and the new date is on or after today → `setDriverStatus('approved')` (F24). Audit `approve_renewal`. Notify `RENEWAL_APPROVED`.
      - **vehicle_change:** `driverRepo.approveVehicleChange`. A `CONFLICT` → rollback and 409 `PLATE_ALREADY_REGISTERED`. Then `documentRepo.recalculateReverificationDate`. Audit `approve_vehicle_change`. Notify `VEHICLE_CHANGE_APPROVED`.
6. **Reject, in one transaction:** lock and classify as above. Reject every pending document with `documentRepo.reject(id, adminId, reason)`. Then:
   - application → `setDriverStatus('rejected')`;
   - vehicle_change → `rejectVehicleChange`;
   - renewal → nothing more (the driver keeps the current status until the sweep).

   Audit `reject_driver`, `reject_renewal` or `reject_vehicle_change`, with the reason. Notify the matching type with `{ reason }`.

7. OpenAPI: tag `admin-verification`.

**Testing** (`tests/api/b09.verification.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Queue:** it lists Omar (`vehicle_change`, documents 10 and 11) and Nour (`application`, documents 13–15), in that order (oldest pending document first). Each document has a `fileUrl`.
- **Roles:** the `finance` token on the queue → 403, plus an `access_denied` audit row. The `super` token → 403 too (F40).
- **Approve Nour:** → `driverStatus` approved and `reverificationDate` "2027-12-01" (the earlier of 2029-08-01 and 2027-12-01). An audit row `approve_driver`. With Nour's `device_token` set, the fake push received `DRIVER_APPROVED`.
- **Approve Omar's change:** `driver_profile` 2 now has `34-56789`, Hyundai Ioniq 5, electric, capacity 5, and `pending_vehicle` NULL. `reverification_date` = min(2034-03-01, 2028-06-01) = "2028-06-01".
- **Plate taken:** submit a vehicle change for Layla with plate P, then insert P directly as another driver's plate. Approving → 409 `PLATE_ALREADY_REGISTERED`, and Layla's `pending_vehicle` and documents are unchanged.
- **Reject:**
  - With `reasonCode: 'OTHER'` and no note → 422.
  - Rejecting an application (re-create one for Sara through the B8 endpoint) → `driver_status` rejected, documents rejected with reason "DOCUMENT_UNREADABLE: blurry", and an audit row.
- **Renewal of a suspended driver:** set Layla's `driver_status` to `suspended` in the test. Layla can still submit a renewal (approved or suspended). Approve → `approved`, with the date recalculated.
- **Files:** downloading a newly uploaded document's file → 200. A seed document → 404 `FILE_MISSING`.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B10: Super Admin: admins, settings, audit log, broadcasts

**Goal.** The Super Admin's FR04 duties: create and deactivate admins, set fare rates, emission factors and the other settings, see the audit log (F33), and send maintenance broadcasts (UC-11 1a, NFR01). Also a public settings endpoint for the apps (F34).

**Prerequisites.** B9.

**Steps**

1. **Repository additions:**
   - `adminRepo.list(conn, { limit, offset })`.
   - `userRepo.listPushTargets(conn, { afterId, limit })`: active users with a non-null `device_token`, by id.
2. New catalog type `MAINTENANCE`: "Planned maintenance on {when} (Jordan time): {message}" · "صيانة مجدولة في {when} (بتوقيت الأردن): {message}". `when` is formatted with `Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Amman', dateStyle: 'medium', timeStyle: 'short' })`.
3. **Setting rules** (`src/services/settingsService.js`):

| Key                                          | Pattern                 | Rule |
| -------------------------------------------- | ----------------------- | ---- |
| `rate_per_km_electric`, `rate_per_km_hybrid` | `^\d{1,3}(\.\d{1,3})?$` | > 0  |
| `ef_petrol`, `ef_hybrid`, `ef_electric`      | `^\d{1,3}(\.\d{1,3})?$` | > 0  |
| `commission_per_ride`                        | `^\d{1,3}(\.\d{1,2})?$` | ≥ 0  |
| `driver_min_balance`                         | `^\d{1,4}(\.\d{1,2})?$` | ≥ 0  |
| `match_radius_km`                            | `^\d{1,2}(\.\d{1,3})?$` | > 0  |

Rides already created keep their own copy of the rate (FR21). New rides and reports use the new values. 4. Endpoints. All need `requireAdmin('super_admin')` except `/settings/public`.

| Method and path                     | Body                                                                                      | Success                                                                                                                      | Errors                                                            |
| ----------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| GET `/admin/admins`                 | `page, pageSize`                                                                          | 200 list `{ id, fullName, username, role, isActive }`                                                                        |                                                                   |
| POST `/admin/admins`                | `{ fullName: 1–100, username: ^[a-z0-9_.]{3,50}$, password: password rule, role }`        | 201 the admin                                                                                                                | 409 `USERNAME_TAKEN`                                              |
| POST `/admin/admins/:id/deactivate` | `{ reason }`                                                                              | 200 the admin; sockets of that admin disconnected                                                                            | 404, 409 `CANNOT_DEACTIVATE_SELF`, 409 `ALREADY_INACTIVE`         |
| GET `/admin/settings`               | —                                                                                         | 200 `{ data: { rate_per_km_electric: "0.040", ... } }`, all 8                                                                |                                                                   |
| PUT `/admin/settings/:key`          | `{ value, reason }`                                                                       | 200 `{ data: { key, value, previous } }`                                                                                     | 404 `UNKNOWN_SETTING`, 422 `VALIDATION_FAILED`                    |
| GET `/admin/audit-log`              | query `adminId?, action?, targetType?, targetId?, from? (ISO), to? (ISO), page, pageSize` | 200 list `{ id, adminId, adminUsername, action, targetType, targetId, reason, createdAt }`, newest first                     |                                                                   |
| POST `/admin/broadcasts`            | `{ message: 1–300, downtimeStartsAt: isoDateTime }`                                       | 202 `{ data: { recipients } }`                                                                                               | 422 `BROADCAST_TOO_LATE` (`downtimeStartsAt < now + 24 h`, NFR01) |
| GET `/settings/public`              | user token                                                                                | 200 `{ data: { depositJod: "1.00", driverMinBalance, matchRadiusKm, ratesPerKm: { electric, hybrid }, commissionPerRide } }` |                                                                   |

5. **Audit and side effects:**
   - `create_admin` (target `admin`).
   - `deactivate_admin`, with the reason (`adminRepo.setActive(false)` bumps `token_version`); then dispatch `{ to: 'disconnect', adminId }`.
   - `update_setting`, with reason `"<key>: <previous> -> <value>. <reason>"`, in the same transaction as `settingRepo.update`.
   - `send_broadcast`, with the message as the reason.
   - **The broadcast:** the audit row is written first. Then, outside the transaction, page through `listPushTargets` 500 at a time, and call `pushSender.sendMany` with `MAINTENANCE`. Invalid tokens are cleared as in B6. Also emit `notification` to every connected user with `io.emit`. `recipients` is the number of tokens tried.
6. OpenAPI: tags `admin-super` and `settings`.

**Testing** (`tests/api/b10.super-admin.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Admins:**
  - Create a `finance` admin → 201, and it can log in. A duplicate username → 409 `USERNAME_TAKEN`.
  - The `support` token on `/admin/admins` → 403.
  - Deactivating yourself → 409. Deactivating the new admin → its token → 401, plus an audit row with the reason.
- **Settings:**
  - Set `rate_per_km_electric` to `0.045` → 200 with `previous` "0.040", and an audit row. `abc` → 422. `0` → 422. `match_radius_km` `1.5` → 200.
  - A ride created afterwards through `rideRepo.create` copies 0.045, and seed ride 4 still shows 0.040.
- **Broadcast:**
  - `downtimeStartsAt` at now + 23 h → 422. At now + 25 h, with device tokens set for users 1, 3 and 4 → 202 with `recipients` 3, and the fake push got 3 `MAINTENANCE` messages.
- **Audit log:** filtering by `action=update_setting` returns only those rows.
- **Public settings:** `/settings/public` for user 4 shows `depositJod` "1.00" and `driverMinBalance` "5.00".

**Done when** all tests pass, and docs and lint pass.

---

### Phase B11: Wallet (user side)

**Goal.** FR03 and FR09 for users: view the wallet and ledger, submit a CliQ top-up with proof, and request a withdrawal (UC-21), with the O14 reference rule (F7).

**Prerequisites.** B10.

**Steps**

1. `src/services/walletService.js`, `controllers/wallet.controller.js`, `routes/wallet.routes.js` and `serializers/wallet.js`. All need `requireUser`.
2. `withdrawableCents(user, isApprovedDriver)`: an approved driver (`driver_status = 'approved'`) gets `available`. Anyone else gets `max(available − DEPOSIT_CENTS, 0)`. `available = wallet_balance − held_balance`, and it is 0 when the balance is negative (UC-21).

| Method and path            | Body                                                                                                                                                                | Success                                                                                                                                                                                                             | Errors                                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/wallet`              | —                                                                                                                                                                   | 200 `{ data: { balance, held, available, withdrawable, driverMinBalance, isApprovedDriver, canOfferRides: isApprovedDriver && available ≥ driverMinBalance, canRequestRides: balance ≥ 0 && available ≥ "1.00" } }` |                                                                                                                                                                                                                                       |
| GET `/wallet/transactions` | `page, pageSize`                                                                                                                                                    | 200 list `{ id, type, amount, status, rideId, bookingId, cliqReference, note, createdAt }`, newest first                                                                                                            |                                                                                                                                                                                                                                       |
| POST `/wallet/topups`      | multipart: `amount` (money 1.00–500.00), `cliqReference` (trimmed, `^[A-Za-z0-9-]{1,50}$`), `transferAt` (isoDateTime, not after `now`), file `proof` (JPEG or PNG) | 201 `{ data: transaction }` (status `pending`)                                                                                                                                                                      | 409 `CLIQ_REFERENCE_USED`, 422 `TRANSFER_TIME_IN_FUTURE`, 422 `FILE_REQUIRED`, 413, 415                                                                                                                                               |
| POST `/wallet/withdrawals` | `{ amount (money > 0), payoutName (≤ 150, at least 4 space-separated words), payoutAlias (1–50) }`                                                                  | 201 `{ data: transaction }` (status `pending`)                                                                                                                                                                      | 422 `NEGATIVE_BALANCE`, 422 `MIN_BALANCE_MUST_REMAIN` (passenger: amount ≤ available but leaves less than 1.00: "A minimum balance of 1 JOD must remain in your wallet."), 422 `AMOUNT_EXCEEDS_WITHDRAWABLE` (`details.withdrawable`) |

3. **Top-up:** save the proof as kind `proofs`. Then `walletRepo.submitTopup` in a transaction. A `CONFLICT` on `uq_wt_live_cliq_reference` → 409 `CLIQ_REFERENCE_USED`, and the file is removed. After commit, the admin alert `admin:topup_submitted` to `['finance']` `{ transactionId, userId, amount }`.
4. **Withdrawal:** in a transaction, `SELECT … FOR UPDATE` the user and run the checks above in that order. Then `walletRepo.requestWithdrawal({ isApprovedDriver })`; `null` → 422 `AMOUNT_EXCEEDS_WITHDRAWABLE`. After commit, the admin alert `admin:withdrawal_requested` to `['finance']`. If the user is an approved driver and the remaining available balance is below `driver_min_balance`, the response adds `warning: 'BELOW_DRIVER_MINIMUM'` (UC-21 step 8; ride creation is blocked in B14).
5. OpenAPI: tag `wallet`.

**Testing** (`tests/api/b11.wallet.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Wallet view:** user 4 → balance "16.30", held "3.00", available "13.30", withdrawable "12.30". User 1 (approved driver, 12.65, nothing held) → withdrawable "12.65", `canOfferRides` true.
- **Transactions:** user 4's list includes the rejected top-up 35 with its note, newest first, and pagination works.
- **Top-up:**
  - "10.00" with a new reference → 201 pending, and the balance is unchanged.
  - Reference `CQ-100009` (Khaled's pending one) → 409 `CLIQ_REFERENCE_USED`.
  - Reference `CQ-100010` (rejected) → 201 (O14).
  - `transferAt` in the future → 422. Amount "0.50" or "501.00" → 422.
- **Withdrawal:**
  - User 3 (Sara: 19.65, held 6.00, available 13.65): requesting "12.65" → 201. "13.50" → 422 `MIN_BALANCE_MUST_REMAIN`. "20.00" → 422 `AMOUNT_EXCEEDS_WITHDRAWABLE`.
  - Layla withdraws "8.00" → 201 with `warning` `BELOW_DRIVER_MINIMUM` (12.65 − 8 = 4.65 < 5).
  - A payout name with 3 words → 422.
- The 6 consistency checks pass after the test.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B12: Finance admin

**Goal.** UC-17 Manage Payments: the top-up queue (approve with debt recovery and automatic payment of unpaid bookings, or reject), withdrawals (complete, reject, log a failed transfer), reversals, a transaction search, and the banned-user payout (FR02, FR03, F9, F10).

**Prerequisites.** B11.

**Steps**

1. **Repository additions** (`src/db/walletRepo.js`):
   - `findById(conn, id)`.
   - `search(conn, { userId, type, status, from, to, limit, offset })`, newest first, joined with `user.full_name` and `phone`.
   - `adminPayout(conn, { userId, amountCents, payoutName, payoutAlias, adminId, note, now })`:
     ```sql
     UPDATE `user` SET wallet_balance = wallet_balance - CAST(? AS DECIMAL(10,2))
     WHERE id = ? AND status = 'banned' AND held_balance = 0 AND wallet_balance = CAST(? AS DECIMAL(10,2)) AND wallet_balance > 0
     ```
     0 rows → return null. Otherwise insert the row `withdrawal −amount completed`, with the payout name and alias, `processed_by = adminId` and the note. Return the id.
2. **Reason codes** in `config/reasonCodes.js`: `TOPUP_REJECT = ['REFERENCE_NOT_FOUND', 'AMOUNT_MISMATCH', 'PROOF_UNCLEAR', 'OTHER']`. The stored note is `"<CODE>: <note>"` (≤ 255 characters). The note is required for `OTHER`.
3. New catalog types:
   - `TOPUP_APPROVED`: "Your top-up of {amount} JOD was approved" · "تمت الموافقة على شحن {amount} دينار"
   - `TOPUP_REJECTED`: "Your top-up was rejected: {reason}" · "تم رفض طلب الشحن: {reason}"
   - `WITHDRAWAL_COMPLETED`: "{amount} JOD was sent to your CliQ account" · "تم تحويل {amount} دينار إلى حساب كليك الخاص بك"
   - `WITHDRAWAL_REJECTED`: "Your withdrawal was rejected: {reason}" · "تم رفض طلب السحب: {reason}"
   - `DEBT_RECOVERED`: "{amount} JOD from an unpaid fare was paid to you" · "تم دفع {amount} دينار لك من أجرة غير مدفوعة"
   - `FARE_PAID`: "The fare of {fare} JOD for booking #{bookingId} is paid" · "تم دفع أجرة الحجز رقم {bookingId} وقدرها {fare} دينار"
4. Endpoints. All need `requireAdmin('finance')`.

| Method and path                                       | Body                                                        | Success                                                                                                                                                                                                                                        | Errors                                                                                                                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET `/admin/finance/topups`                           | —                                                           | 200 queue (oldest first): `{ id, user: { id, fullName, phone, balance, held }, amount, cliqReference, transferAt, submittedAt, ageMinutes, overdue (age > 240 min, TOPUP_TARGET_HOURS), proofUrl: '/api/v1/admin/finance/topups/<id>/proof' }` |                                                                                                                                                                    |
| GET `/admin/finance/topups/:id/proof`                 | —                                                           | 200 file                                                                                                                                                                                                                                       | 404, 404 `FILE_MISSING`                                                                                                                                            |
| POST `/admin/finance/topups/:id/approve`              | `{}`                                                        | 200 `{ data: { transactionId, userId, amount, recovered: [{ bookingId, driverId, amount }], paidBookingIds, stoppedAtBookingId } }`                                                                                                            | 409 `NOT_PENDING`                                                                                                                                                  |
| POST `/admin/finance/topups/:id/reject`               | `{ reasonCode, note }`                                      | 200                                                                                                                                                                                                                                            | 409 `NOT_PENDING`, 422                                                                                                                                             |
| GET `/admin/finance/withdrawals`                      | —                                                           | 200 queue `{ id, user, amount (positive), payoutName, payoutAlias, requestedAt, ageMinutes }`                                                                                                                                                  |                                                                                                                                                                    |
| POST `/admin/finance/withdrawals/:id/complete`        | `{}`                                                        | 200                                                                                                                                                                                                                                            | 409 `NOT_PENDING`                                                                                                                                                  |
| POST `/admin/finance/withdrawals/:id/reject`          | `{ reason }`                                                | 200 (hold released)                                                                                                                                                                                                                            | 409 `NOT_PENDING`                                                                                                                                                  |
| POST `/admin/finance/withdrawals/:id/transfer-failed` | `{ reason }`                                                | 200 (audit only; the money stays held, UC-17 5a)                                                                                                                                                                                               | 409 `NOT_PENDING`                                                                                                                                                  |
| GET `/admin/finance/transactions`                     | query `userId?, type?, status?, from?, to?, page, pageSize` | 200 list                                                                                                                                                                                                                                       |                                                                                                                                                                    |
| POST `/admin/finance/transactions/:id/reverse`        | `{ reason }`                                                | 201 `{ data: { reversalId } }`                                                                                                                                                                                                                 | 404, 409 `NOT_REVERSIBLE` (not completed, for example a pending top-up or withdrawal, or itself a reversal), 409 `ALREADY_REVERSED` (CONFLICT on `uq_wt_reverses`) |
| POST `/admin/finance/users/:userId/payout`            | `{ payoutName, payoutAlias, reason }`                       | 201 `{ data: { transactionId, amount } }`                                                                                                                                                                                                      | 409 `PAYOUT_NOT_ALLOWED` (`details: { status, balance, held }`)                                                                                                    |

5. **Transactions and side effects:**
   - **Approve:** `withTransaction(conn => approveTopupAndSettle(conn, txId, adminId, now))` (existing; it locks bookings before wallet rows). `null` → 409 `NOT_PENDING`. Audit `approve_topup` in the same transaction. Notifications:
     - `TOPUP_APPROVED` to the user;
     - `DEBT_RECOVERED` to each driver in `recovered`;
     - `FARE_PAID` to the passenger and the driver of each paid booking;
     - socket `booking:updated` to the passenger for each paid booking.
   - **Reject:** `rejectTopup` (0 rows → 409). Audit `reject_topup` with the reason. Notify `TOPUP_REJECTED`.
   - **Withdrawals:** complete → `completeWithdrawal` (false → 409), audit `complete_withdrawal`, notify. Reject → `rejectWithdrawal`, audit `reject_withdrawal`, notify. Transfer failed → check pending, then audit `withdrawal_transfer_failed` with the reason.
   - **Reverse:** `walletRepo.reverse` → `LedgerError NOT_REVERSIBLE` gives 409, `LedgerError NOT_FOUND` gives 404, and `CONFLICT` gives 409 `ALREADY_REVERSED`. Audit `reverse_transaction`, target `wallet_transaction` / the original id. Pending top-ups and withdrawals are decided through their queues, not reversed.
   - **Payout (F9):** lock the user. The user must be banned, with balance > 0 and held 0, otherwise 409 `PAYOUT_NOT_ALLOWED`. Then `adminPayout` with the whole balance. Audit `banned_user_payout`.
6. OpenAPI: tag `admin-finance`.

**Testing** (`tests/api/b12.finance.test.js`; calls `rebuildTestDb()` in `afterAll`; the 6 consistency checks pass after each money step)

- **Approve:** approving seed top-up 34 (Khaled, 10.00) → Khaled's balance 26.30, an audit row, and a `TOPUP_APPROVED` push when Khaled's token is set. Approving it again → 409 `NOT_PENDING`.
- **Unpaid bookings:** insert a pending 5.00 top-up for Rami (6) with `walletRepo.submitTopup` in the test, then approve it → `paidBookingIds` contains 15 (fare 1.45), and booking 15 is `paid`.
- **Debt recovery:** insert a pending 5.00 top-up for Dana (7), then approve → `recovered` [{ bookingId: 16, driverId: 2, amount: "0.10" }], and Dana's balance becomes 4.90.
- **Payout:** Dana is banned with 4.90 and nothing held → 201, balance 0.00, and a completed withdrawal row with `processed_by` 3. A second payout → 409 `PAYOUT_NOT_ALLOWED`. A payout for user 4 → 409.
- **Reject:** a new top-up with reason `AMOUNT_MISMATCH` and note "sent 5" → note "AMOUNT_MISMATCH: sent 5". Resubmitting the same reference through B11 → 201.
- **Withdrawals:** completing Sara's pending withdrawal 31 → balance 15.65 and held 2.00. Transfer-failed on a new withdrawal → only an audit row, and it stays pending.
- **Reversal:** reversing commission row 12 → 201, and Layla's balance goes up 0.10. Again → 409 `ALREADY_REVERSED`. Reversing reversal row 20 → 409 `NOT_REVERSIBLE`.
- **Roles:** the `support` token → 403 on every finance route.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B13: Maps integration (OSRM and Nominatim)

**Goal.** Clients for the self-hosted OSRM (route, distance, duration) and Nominatim (search, reverse geocoding), and endpoints the apps use for address search and route preview (X4 §1.4.5, UC-12, UC-13).

**Prerequisites.** B12, M2, M3 and M4. Before coding, check that `curl "$OSRM_URL/route/v1/driving/35.9066,31.9640;35.8730,32.0140?overview=false"` returns `"code":"Ok"` and `curl "$NOMINATIM_URL/status?format=json"` returns `"message":"OK"`. If not, STOP and ask the owner to start the containers.

**Steps**

1. `src/integrations/osrm.js` `createOsrm({ baseUrl, timeoutMs = 5000 })`:
   - `route(points)` (2–7 points of `[lng, lat]`) fetches `GET <base>/route/v1/driving/<lng,lat;...>?overview=full&geometries=geojson&steps=false` with `AbortSignal.timeout`.
   - `code === 'Ok'` → `{ coordinates: routes[0].geometry.coordinates, distanceKm: round2(distance / 1000), durationMin: Math.ceil(duration / 60) }`.
   - `code === 'NoRoute'` → `AppError NO_ROUTE` (422).
   - Any network error, timeout, non-2xx answer or other code → `AppError ROUTING_UNAVAILABLE` (503).
2. `src/integrations/nominatim.js` `createNominatim({ baseUrl, timeoutMs = 5000 })`:
   - `search(q, lang)` fetches `GET <base>/search?q=<q>&format=jsonv2&countrycodes=jo&limit=5&accept-language=<lang>` and returns `[{ address: display_name, lng: Number(lon), lat: Number(lat) }]`.
   - `reverse(lng, lat, lang)` fetches `GET <base>/reverse?lat=&lon=&format=jsonv2&accept-language=<lang>` and returns `{ address }` or null.
   - Failures → `AppError GEOCODING_UNAVAILABLE` (503).
3. `deps.maps = { osrm, nominatim }` in `createApp` and `server.js`, built from `OSRM_URL` and `NOMINATIM_URL`. `loadAppConfig` requires both keys from B13 on.
4. `src/services/geoService.js` plus endpoints (`requireUser`; `routes/geo.routes.js`):

| Method and path    | Input                                               | Success                                                                  | Errors                                                      |
| ------------------ | --------------------------------------------------- | ------------------------------------------------------------------------ | ----------------------------------------------------------- |
| GET `/geo/search`  | query `q` 2–200, `lang` `ar` \| `en` (default `ar`) | 200 `{ data: [{ address, lng, lat }] }` (results outside Jordan dropped) | 503 `GEOCODING_UNAVAILABLE`                                 |
| GET `/geo/reverse` | query `lng, lat` (in Jordan), `lang`                | 200 `{ data: { address } }`                                              | 404 `NOT_FOUND`, 422 `OUTSIDE_JORDAN`, 503                  |
| POST `/geo/route`  | `{ points: [{ lng, lat }] (2–7) }`                  | 200 `{ data: { coordinates, distanceKm, durationMin } }`                 | 422 `NO_ROUTE`, `OUTSIDE_JORDAN`, 503 `ROUTING_UNAVAILABLE` |

5. `tests/fakes/mapsServer.js` (Part C10): `startFakeMaps({ routes: { '<lng,lat;lng,lat>': { distance, duration, coordinates } }, defaultRoute: (points) => a straight line through the points with distance = the sum of haversine distances × 1.25, duration = distance / 11 m/s })`. It has switches `fail('osrm' | 'nominatim', 'http500' | 'timeout')` and `close()`.
6. `scripts/smoke-maps.js` (`"smoke:maps": "node scripts/smoke-maps.js"`), against the real services:
   - route Abdali `[35.9066, 31.9640]` → University of Jordan `[35.8730, 32.0140]`: `distanceKm` between 5 and 15;
   - `search('Abdali', 'en')` returns at least 1 result in Jordan;
   - `reverse(35.9066, 31.9640)` returns an address.

   It prints PASS or FAIL for each and exits 1 on any failure.

7. OpenAPI: tag `geo`.

**Testing** (`tests/api/b13.maps.test.js`, using the fake maps server)

- `/geo/route` with 2 points → `distanceKm` and `durationMin` as the fake computes them, and `coordinates` is an array of `[lng, lat]`.
- A point at lng 40 → 422 `OUTSIDE_JORDAN`. 8 points → 422.
- OSRM answering 500 → 503 `ROUTING_UNAVAILABLE`. A delay longer than `timeoutMs` (test value 200 ms) → 503. `NoRoute` → 422 `NO_ROUTE`.
- `/geo/search?q=Abdali` → results. Nominatim down → 503 `GEOCODING_UNAVAILABLE`. A `q` of 1 character → 422.
- **Manual:** `npm run smoke:maps` → 3 PASS lines. The agent runs it and puts the output in the report.

**Done when** the tests pass, the smoke check passes against the real containers, and docs and lint pass.

---

### Phase B14: Rides: create, list, edit

**Goal.** UC-12 Offer Ride, UC-13 Set Intermediate Stops and UC-22 Edit Ride (FR01 departure date, FR13 minimum balance, FR14, FR24, F22, F31, F38).

**Prerequisites.** B13.

**Steps**

1. **Repository additions:**
   - `rideRepo.updateSeatsBeforeAcceptance(conn, rideId, seats)`:
     ```sql
     UPDATE ride SET seats_total = ?, seats_available = ?, status = 'available'
     WHERE id = ? AND status IN ('available','full')
       AND NOT EXISTS (SELECT 1 FROM booking b WHERE b.ride_id = ride.id AND b.status IN ('accepted','on_board'))
     ```
   - `rideRepo.countBookings(conn, rideId)` returns `{ pending, accepted, onBoard }`.
   - `bookingRepo.updatePlannedKm(conn, id, km)`: `UPDATE booking SET planned_km = ? WHERE id = ? AND status = 'pending'`.
2. **Constant** added to `config/rules.js`: `MAX_STOPS: 5` (F31).
3. `src/serializers/ride.js`, the driver view:

   ```json
   { "id": 11, "status": "available", "start": { "address": "Abdali", "lng": 35.9066, "lat": 31.964 }, "end": { ... },
     "stops": [{ "seq": 1, "address": "Shmeisani", "lng": 35.895, "lat": 31.99 }], "route": [[35.9066, 31.964], ...],
     "distanceKm": 8.44, "departureAt": "...Z", "estDurationMin": 12, "estArrivalAt": "...Z", "ratePerKm": "0.040",
     "vehicleType": "electric", "seatsTotal": 3, "seatsAvailable": 3, "actualKm": null,
     "counts": { "pending": 0, "accepted": 0, "onBoard": 0 }, "startedAt": null, "endedAt": null,
     "cancelledBy": null, "cancelReason": null }
   ```

   - `distanceKm` is computed with `turf.length` of the route.
   - The public view (anyone who is not the driver) drops `counts`, `actualKm` and the cancel fields, and adds `driver: { id, fullName, photoUrl, rating }` and `vehicle: { model, color, type }`.

4. `src/services/rideService.js`.

   **`createRide({ driverId, body, now })`:**
   1. The points (start, end, stops) are inside Jordan (validation).
   2. `stops.length <= 5`.
   3. `now + 90 min <= departureAt <= now + 7 days`, otherwise 422 `DEPARTURE_OUT_OF_WINDOW` with `details: { earliest, latest }`.
   4. Read the profile: `pending_vehicle` not null → 409 `VEHICLE_CHANGE_PENDING`. `seats` must be between 1 and `seat_capacity − 1`, otherwise 422 `SEATS_OUT_OF_RANGE` with `details.max`.
   5. **Route:** `osrm.route([start, ...stops, end])`.
   6. **Detour check (UC-13 4a):** for each stop `i`, call `osrm.route` without stop `i`. If `with.distanceKm − without.distanceKm > MAX_STOP_DETOUR_KM (15)` → 422 `STOP_DETOUR_TOO_LONG` with `details.stopIndex`.
   7. **Transaction:**
      - `SELECT … FROM driver_profile WHERE user_id = ? FOR UPDATE`. This serialises ride creation per driver, so the 4-ride limit can't be raced.
      - `countActiveByDriver >= MAX_ACTIVE_RIDES (4)` → 422 `ACTIVE_RIDE_LIMIT` ("Active ride limit reached: complete or cancel a ride first", UC-12).
      - `walletRepo.getBalances`: `availableCents < toCents(setting driver_min_balance)` → 422 `BALANCE_BELOW_DRIVER_MINIMUM` with `details: { required, available }` (FR13 exception 1, FR14 exception 3).
      - `rideRepo.userHasOverlap(driverId, windowFor(departureAt, durationMin))` → 422 `SCHEDULE_OVERLAP`. This blocks overlaps with the driver's own accepted bookings and with their other rides (F22).
      - `rideRepo.create({ …, routeCoords: route.coordinates, estDurationMin: route.durationMin, seats })`. `RideError RIDE_AFTER_REVERIFICATION` → 422 `RIDE_AFTER_REVERIFICATION` with `details` from the error ("Renew your documents", UC-12 7a). `null` → 403 `DRIVER_NOT_APPROVED`.
   8. Return the ride (201).

   **`editRide({ driverId, rideId, body, now })`** (FR24, UC-22). Lock the ride with `SELECT … FOR UPDATE`. Then:
   - Not the driver's ride → 404 `NOT_FOUND`. Status not `available` or `full` → 409 `RIDE_NOT_EDITABLE`.
   - **If the ride has accepted or on-board bookings:**
     - Only `seats` may be in the body. Anything else → 409 `RIDE_LOCKED_AFTER_ACCEPTANCE` ("Cancel and create a new ride to change this.").
     - `seats <= seats_total` → 422 `SEATS_BELOW_ACCEPTED` when below the accepted count, otherwise 422 `SEATS_CAN_ONLY_INCREASE`.
     - `seats > seat_capacity − 1` → 422 `SEATS_OUT_OF_RANGE`.
     - Otherwise `rideRepo.increaseSeats`.
   - **If not:**
     - Merge the body with the current values and re-validate the window and the seat range.
     - If `start`, `end` or `stops` changed, recompute the route and the detours (as in create).
     - `userHasOverlap(…, { excludeRideId })`.
     - `updateBeforeAcceptance` (`RideError RIDE_AFTER_REVERIFICATION` → 422), and `updateSeatsBeforeAcceptance` when `seats` changed.
     - For each **pending** booking, run `matchRoute(newRoute, pickup, dropoff, radiusM)`. No match → `bookingRepo.cancelPending(conn, id, 'system', 'ROUTE_CHANGED', now)` (it releases the hold) and the notification `BOOKING_CANCELLED_ROUTE_CHANGED`. Match → `updatePlannedKm(id, round2(segmentKm))` (F38) and the notification `RIDE_UPDATED`.

5. New catalog types:
   - `RIDE_UPDATED`: "The details of your requested ride changed" · "تغيّرت تفاصيل الرحلة التي طلبتها"
   - `BOOKING_CANCELLED_ROUTE_CHANGED`: "Your request was cancelled because the ride's route changed" · "أُلغي طلبك لأن مسار الرحلة تغيّر"
6. Endpoints (`routes/rides.routes.js`):

| Method and path    | Auth                                      | Body or query                                                                                                                      | Success                                                                                                                                  | Errors                                                     |
| ------------------ | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| POST `/rides`      | `requireDriver()`                         | `{ start: place, end: place, stops?: place[] (≤ 5), departureAt, seats: int }`                                                     | 201 ride                                                                                                                                 | the codes above, 422 `NO_ROUTE`, 503 `ROUTING_UNAVAILABLE` |
| GET `/rides/mine`  | `requireDriver({ allowSuspended: true })` | `status = upcoming \| past \| all` (upcoming: available, full, in_progress; past: completed, cancelled, expired), `page, pageSize` | 200 list (no `route`), upcoming sorted by departure ascending, past by departure descending                                              |                                                            |
| GET `/rides/:id`   | user                                      | —                                                                                                                                  | 200 driver view for the ride's driver; public view for others when the ride is available or full, or when the caller has a booking on it | 404                                                        |
| PATCH `/rides/:id` | `requireDriver()`                         | any of `{ start, end, stops, departureAt, seats }`                                                                                 | 200 ride                                                                                                                                 | the codes above                                            |

`GET /rides/mine` needs a new repository function `rideRepo.listByDriver` with an order option (`order: 'asc' | 'desc'`); add the option without changing the current default. 7. New codes: `DEPARTURE_OUT_OF_WINDOW`, `SEATS_OUT_OF_RANGE`, `STOP_DETOUR_TOO_LONG`, `ACTIVE_RIDE_LIMIT`, `BALANCE_BELOW_DRIVER_MINIMUM`, `SCHEDULE_OVERLAP`, `RIDE_AFTER_REVERIFICATION`, `SEATS_BELOW_ACCEPTED`, `SEATS_CAN_ONLY_INCREASE` (all 422), `VEHICLE_CHANGE_PENDING`, `RIDE_NOT_EDITABLE`, `RIDE_LOCKED_AFTER_ACCEPTANCE` (all 409), `NO_ROUTE` 422, `ROUTING_UNAVAILABLE` 503, `GEOCODING_UNAVAILABLE` 503. 8. OpenAPI: tag `rides`.

**Testing** (`tests/api/b14.rides.test.js`; fake maps server; `fakeClock` at the real current time; calls `rebuildTestDb()` in `afterAll`)

- **Create:**
  - Layla creates a ride departing at now + 3 h → 201, `ratePerKm` "0.040", `vehicleType` electric, `seatsAvailable` 3, and the route stored.
  - Departure at now + 80 min → 422. At now + 7 days + 1 min → 422.
  - `seats: 4` (capacity 4) → 422 `SEATS_OUT_OF_RANGE` with max 3.
- **Limits:**
  - Layla has R3 (in progress) and R4 (available) active. Two creations at now + 3 h and now + 6 h (different times, so they don't overlap each other, F22) → 201. A 5th active ride at now + 9 h → 422 `ACTIVE_RIDE_LIMIT`.
  - 2 parallel creations when 3 rides are active → exactly one 201.
  - A driver whose available balance is 4.99 (set up with `walletRepo.post`) → 422 `BALANCE_BELOW_DRIVER_MINIMUM`.
  - Omar (pending vehicle change) → 409 `VEHICLE_CHANGE_PENDING`. Sara (not a driver) → 403 `DRIVER_NOT_APPROVED`.
- **Route and stops:**
  - The fake makes stop 1 add 16 km → 422 `STOP_DETOUR_TOO_LONG` with `stopIndex` 0. 6 stops → 422.
  - OSRM failing → 503. A point outside Jordan → 422.
- **Re-verification date:** set Layla's `reverification_date` to tomorrow's Jordan date and create a ride for the day after → 422 `RIDE_AFTER_REVERIFICATION`. A ride for tomorrow → 201.
- **Overlap:** Khaled has an accepted booking on R4. Make Khaled an approved driver in the test (profile and status), then create a ride overlapping R4's window → 422 `SCHEDULE_OVERLAP`.
- **Edit:**
  - R4 (accepted booking 5): changing `departureAt` → 409 `RIDE_LOCKED_AFTER_ACCEPTANCE`. `seats: 4` → 422 `SEATS_OUT_OF_RANGE`. `seats: 2` → 422 `SEATS_CAN_ONLY_INCREASE`.
  - R5 (full, 2 seats, Omar capacity 4): `seats: 3` → 200, status `available`, `seatsAvailable` 1.
  - A new ride of Layla with 2 pending requests (created with `walletRepo.hold` and `bookingRepo.createPending` in the test): change `end` so one pickup no longer matches → that booking is `cancelled` with `cancelled_by` system and reason `ROUTE_CHANGED`, its hold is released, and the other keeps its status with an updated `planned_km`. Notifications are recorded.
- `GET /rides/mine?status=upcoming` for Layla lists R3, R4 and the new rides, ascending. `GET /rides/4` by Sara → the public view without `counts`.
- The 6 consistency checks pass.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B15: Search and booking requests

**Goal.** UC-03 Book Ride up to the Pending state: search with the spatial prefilter and Turf, fare ranges, requests that hold the 1.00 deposit, the passenger's booking lists, cancelling a pending request (UC-04 step 3), and changing the payment method (FR07, FR08, FR09, FR21 estimate, NFR07, F6, F47).

**Prerequisites.** B14.

**Steps**

1. **Repository additions:**
   - `ratingRepo.driverSummaries(conn, driverIds)`: `{ [id]: { average, count } }` in one query.
   - `bookingRepo.findWithRide(conn, id)`: the booking, its ride (departure, status, rate, seats, addresses, driver id, est duration) and the driver's public fields and vehicle.
   - `bookingRepo.listForPassenger` gets an order option, the same pattern as B14.
2. `src/serializers/booking.js`:

   ```json
   { "id": 21, "rideId": 4, "status": "pending", "paymentMethod": "wallet",
     "pickup": { "address": "Abdali", "lng": 35.9066, "lat": 31.964 }, "dropoff": { ... }, "plannedKm": 6.2,
     "fareRange": { "min": "0.05", "max": "0.10" }, "fare": null, "paymentStatus": null,
     "requestedAt": "...Z", "expiresAt": "...Z", "acceptedAt": null, "arrivedAt": null, "completedAt": null,
     "cancelledBy": null, "reasonCode": null, "chatOpen": false,
     "ride": { "departureAt": "...Z", "estArrivalAt": "...Z", "status": "available", "startAddress": "...", "endAddress": "...",
               "driver": { "id": 1, "fullName": "Layla Haddad", "photoUrl": null, "rating": { "average": 4.5, "count": 2 } },
               "vehicle": { "model": "Nissan Leaf", "color": "White", "type": "electric", "plateNumber": null } },
     "rating": { "given": null, "received": null } }
   ```

   - `expiresAt = min(requestedAt + 12 h, departureAt − 30 min)`, only while pending.
   - `fareRange` = `fareRange(plannedKm, rate, seatsTotal)` with `fromCents`.
   - `plateNumber` only when the status is `accepted`, `on_board` or `completed` (F47, used by the trip share sheet, FR26).
   - `chatOpen` = status `accepted` (since F54: `pending` or `accepted`).
   - The driver's view of a booking (B16) uses the same shape plus `passenger: { id, fullName, photoUrl, rating }`.

3. **Search** (`src/services/searchService.js`; reuses `services/search.js` `searchRides`):
   - `GET /rides/search?pickupLng&pickupLat&dropoffLng&dropoffLat&date` (`requireUser`). `date` is a `YYYY-MM-DD` Jordan date from today to today + 7, otherwise 422 `DATE_OUT_OF_RANGE`.
   - `{ startUtc, endUtc } = ammanDayRange(date)`, and `excludeDriverId = req.userId`.
   - Result: `{ data: { rides: [item], alternativeTimes: [item] } }`. An item is:
     ```json
     { "rideId": 4, "departureAt": "...Z", "estArrivalAt": "...Z", "seatsAvailable": 2,
       "startAddress": "...", "endAddress": "...",
       "driver": { "id": 1, "fullName": "...", "photoUrl": null, "rating": {...} },
       "vehicle": { "model": "...", "color": "...", "type": "electric" },
       "pickupDistanceM": 120, "dropoffDistanceM": 80, "segmentKm": 3.1,
       "fareRange": { "min": "0.05", "max": "0.05" } }
     ```
   - The search SQL must also return `seats_total` (it does). The driver ratings come in one batch call.
4. **Request** (`src/services/bookingService.js` `requestBooking({ passengerId, body, now })`). One transaction, in this order:
   1. `SELECT … FROM ride WHERE id = ? FOR UPDATE` (ride first, the lock order). Missing → 404.
   2. `status <> 'available'` → 409 `RIDE_NOT_AVAILABLE`. `driver_id = passengerId` → 422 `OWN_RIDE`. `departure_at < now + 60 min` → 422 `DEPARTURE_TOO_SOON`.
   3. `matchRoute(route, pickup, dropoff, radiusM)`, where `radiusM` = `match_radius_km` × 1000. No match → 422 `ROUTE_DOES_NOT_MATCH`. `plannedKm = max(round2(segmentKm), 0.01)` (F6; no OSRM call).
   4. `countPendingByPassenger >= 3` → 422 `TOO_MANY_PENDING_REQUESTS` (FR08).
   5. `countPendingByRide >= 8` → 422 `RIDE_PENDING_LIMIT` (FR15).
   6. `userHasOverlap(passengerId, windowFor(departure_at, est_duration_min))` → 422 `SCHEDULE_OVERLAP` (FR08).
   7. `SELECT wallet_balance, held_balance FROM user WHERE id = ? FOR UPDATE`. Balance < 0 → 422 `NEGATIVE_BALANCE`. `walletRepo.hold(D)` false → 422 `INSUFFICIENT_BALANCE` ("Top up your wallet: 1.00 JOD is held for each request").
   8. `bookingRepo.createPending`. `CONFLICT` (`uq_booking_live`) → 409 `ALREADY_REQUESTED`. `null` → 409 `RIDE_NOT_AVAILABLE`.

   After commit: `BOOKING_REQUEST_RECEIVED` to the driver, and `booking:updated` to the driver's `user:` room. Response 201 booking.

5. **Pending cancellation:** `POST /bookings/:id/cancel` (passenger owner). `pending` → `bookingRepo.cancelPending(conn, id, 'passenger', 'PASSENGER_CANCELLED', now)` → 200 `{ data: { booking, depositRefunded: true } }`, plus the driver notification `BOOKING_CANCELLED_BY_PASSENGER` (UC-14 2a). For any other status in B15 → 409 `CANNOT_CANCEL`. B17 adds the accepted case to this same endpoint.
6. **Payment method:** `PATCH /bookings/:id/payment-method` `{ paymentMethod }` (passenger owner) → `paymentRepo.changePaymentMethod`. 0 rows → 409 `PAYMENT_METHOD_LOCKED` ("The fare is already paid", FR09).
7. **Lists:**
   - `GET /bookings/mine?status=active|past|all&page&pageSize`. Active: pending, accepted, on_board, plus completed with payment_status unpaid or disputed. Past: rejected, expired, cancelled, no_show, and completed with payment_status paid or defaulted.
   - `GET /bookings/:id`: the passenger owner, or the ride's driver; anyone else → 404.
8. New catalog types:
   - `BOOKING_REQUEST_RECEIVED`: "New request from {passengerName} for your ride on {departure}" · "طلب جديد من {passengerName} لرحلتك بتاريخ {departure}"
   - `BOOKING_CANCELLED_BY_PASSENGER`: "{passengerName} cancelled their booking" · "ألغى {passengerName} حجزه"

   `departure` is formatted in Asia/Amman, as in B10.

9. New codes: `DATE_OUT_OF_RANGE` 422, `RIDE_NOT_AVAILABLE` 409, `OWN_RIDE` 422, `DEPARTURE_TOO_SOON` 422, `ROUTE_DOES_NOT_MATCH` 422, `TOO_MANY_PENDING_REQUESTS` 422, `RIDE_PENDING_LIMIT` 422, `NEGATIVE_BALANCE` 422 (from B7), `INSUFFICIENT_BALANCE` 422, `ALREADY_REQUESTED` 409, `CANNOT_CANCEL` 409, `PAYMENT_METHOD_LOCKED` 409.
10. OpenAPI: tags `search` and `bookings`.

**Testing** (`tests/api/b15.booking-requests.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Search:**
  - Sara searches pickup `[35.9066, 31.9640]` (Abdali) and drop-off `[35.8950, 31.9900]` (Shmeisani) for tomorrow's Jordan date (R4 departs at seed time + 1 day; compute the date from R4's `departure_at` with `localDate`) → R4 is returned with `fareRange` and the driver's rating 4.5.
  - Layla searching the same → R4 is not returned (her own ride). Swapping pickup and drop-off → no rides, and `alternativeTimes` is an array.
  - A date 8 days ahead → 422.
- **Request:**
  - Sara requests R4 by wallet → 201 pending, `expiresAt` = min(rule), and Sara's held balance 6.00 → 7.00.
  - Again → 409 `ALREADY_REQUESTED`. Layla requesting R4 → 422 `OWN_RIDE`.
- **Pending limits:** Sara with 3 pending requests (on test rides created with repositories) → the 4th → 422 `TOO_MANY_PENDING_REQUESTS`. A ride with 8 pending requests → the 9th → 422 `RIDE_PENDING_LIMIT`.
- **Overlap:** Khaled (accepted on R4) requesting another ride in the same window → 422 `SCHEDULE_OVERLAP`.
- **Money:** a user with 0.50 available → 422 `INSUFFICIENT_BALANCE`. Dana's token → 403/401 (banned).
- **Timing and route:** a ride departing at now + 50 min → 422 `DEPARTURE_TOO_SOON`. A drop-off 3 km from the route → 422 `ROUTE_DOES_NOT_MATCH`.
- **Concurrency:** 2 parallel requests by the same new passenger on the same ride → one 201 and one 409.
- **Cancel:** cancelling Sara's pending request → 200 and the hold back to 6.00. Khaled cancelling accepted booking 5 → 409 `CANNOT_CANCEL` (until B17).
- **Payment method:** changing it on a pending booking → 200. On seed booking 1 (paid) → 409.
- `GET /bookings/mine?status=past` for Khaled includes bookings 2, 3 and 11. `GET /bookings/5` by Layla (the driver) → 200, by Sara → 404.
- The 6 consistency checks pass.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B16: Driver request management

**Goal.** UC-14 Manage Ride Requests: view the requests with the passenger's profile and points, accept atomically (FR15, NFR07), and reject with a reason code (F14, F37).

**Prerequisites.** B15.

**Steps**

1. **Reason codes** (`config/reasonCodes.js`): `REQUEST_REJECT = ['PICKUP_TOO_FAR', 'ROUTE_MISMATCH', 'SCHEDULE_CHANGE', 'OTHER']`.
2. New catalog types:
   - `BOOKING_ACCEPTED`: "Your request was accepted. Chat with your driver now." · "تم قبول طلبك. يمكنك الآن مراسلة السائق."
   - `BOOKING_REJECTED`: "Your request was declined" · "تم رفض طلبك" (`params.reason`: `RIDE_FULL` or a reason code)
   - `BOOKING_CANCELLED_OVERLAP`: "Another request of yours was cancelled because it overlaps your accepted booking" · "أُلغي طلب آخر لك لتعارضه مع حجزك المقبول"
3. Endpoints (`requireDriver()`; the ride must belong to the driver, otherwise 404):

| Method and path             | Body             | Success                                                                                                                                                                                         | Errors                                                         |
| --------------------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| GET `/rides/:id/requests`   | —                | 200 pending bookings, each in the driver booking view (passenger profile with photo and rating as a passenger, pickup and drop-off points, `plannedKm`, `fareRange`, `expiresAt`), oldest first | 404                                                            |
| GET `/rides/:id/bookings`   | `status?`        | 200 every booking of the ride, in the driver view                                                                                                                                               | 404                                                            |
| POST `/bookings/:id/accept` | `{}`             | 200 `{ data: { booking, rideFull, autoRejectedIds, cancelledOverlapIds } }`                                                                                                                     | 404, 409 `RIDE_FULL`, 409 `NOT_PENDING`, 409 `REQUEST_EXPIRED` |
| POST `/bookings/:id/reject` | `{ reasonCode }` | 200 booking                                                                                                                                                                                     | 404, 409 `NOT_PENDING`, 422                                    |

4. **Accept, in one transaction:**
   1. `findWithRide`; not the driver's → 404.
   2. If the booking is `pending` and `now >= expiresAt` (F37): expire it with the **new repository function** `bookingRepo.expireOne(conn, id, now)`. It locks the ride first, then sets `status = 'expired' WHERE id = ? AND status = 'pending'` and releases the hold. The status is `expired`, not `cancelled`, as the FR20 table says. Commit, and answer 409 `REQUEST_EXPIRED` with the notification `BOOKING_EXPIRED`. Add that catalog type now ("Your request expired without an answer" · "انتهت صلاحية طلبك دون رد"); B26 reuses it.
   3. Otherwise `bookingRepo.accept(conn, id, now)` (existing; it locks the ride, takes the seat conditionally, auto-rejects when full, and cancels overlapping requests). `BookingError RIDE_FULL` → 409 `RIDE_FULL` ("Ride full", NFR07). `NOT_PENDING` → 409.

   After commit:
   - `BOOKING_ACCEPTED` to the passenger;
   - `BOOKING_REJECTED { reason: 'RIDE_FULL' }` to each auto-rejected passenger;
   - `BOOKING_CANCELLED_OVERLAP` to the passenger for each cancelled overlap;
   - `ride:updated` `{ rideId, status, seatsAvailable }` to `user:<driverId>`.

5. **Reject:** `bookingRepo.reject(conn, id, reasonCode, now)` (it locks the ride and releases the hold). 0 rows → 409 `NOT_PENDING`. Notify `BOOKING_REJECTED { reason }`.
6. New codes: `RIDE_FULL` 409, `NOT_PENDING` 409 (also used by B12), `REQUEST_EXPIRED` 409.

**Testing** (`tests/api/b16.requests.test.js`; calls `rebuildTestDb()` in `afterAll`)

- **Requests list:** `GET /rides/4/requests` by Layla shows Nour's booking 6 with her photo, rating and points. By Omar → 404.
- **Accept:**
  - Accepting 6 → 200, R4's `seats_available` 2 → 1, and Nour's hold is kept (it is now the deposit).
  - Then Sara requests R4 (B15) and Layla accepts → the ride is `full`, and any other pending request is auto-rejected with its hold released.
  - **Concurrency:** a ride with 1 seat and 2 pending requests; 2 parallel accepts → exactly one 200 and one 409 `RIDE_FULL`. The other booking ends `rejected` with reason `RIDE_FULL`.
  - **Expired:** set the `fakeClock` past a pending request's `expiresAt` and accept → 409 `REQUEST_EXPIRED`, and the booking is `expired` with its hold released.
  - **Overlap:** a passenger with 2 overlapping pending requests on different rides; the first is accepted → the second is `cancelled` with reason `OVERLAP_ACCEPTED`.
- **Reject:** without `reasonCode` → 422. With `PICKUP_TOO_FAR` → 200, `reason_code` stored, the hold released, and the fake push got `BOOKING_REJECTED`.
- The 6 consistency checks pass after each step.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B17: Cancellations

**Goal.** FR10 and UC-04 for passengers (accepted bookings), and FR18 and UC-24 for drivers: removing a passenger and cancelling a ride, with the free windows, deposit forfeits, compensation, cancellation previews (F35) and the immediate late-cancellation flag (F36).

**Prerequisites.** B16.

**Steps**

1. **Reason codes:** `DRIVER_CANCEL = ['VEHICLE_PROBLEM', 'EMERGENCY', 'SCHEDULE_CHANGE', 'OTHER']` and `DRIVER_REMOVE = ['VEHICLE_PROBLEM', 'EMERGENCY', 'SCHEDULE_CHANGE', 'PASSENGER_UNREACHABLE', 'OTHER']`.
2. **Window rules** (`src/services/cancellationRules.js`, pure functions with `now`; every bound is inclusive):
   - `passengerCancelIsFree(acceptedAt, departureAt, now)` = `(now <= acceptedAt + 15 min && now <= departureAt − 60 min) || now <= departureAt − 9 h`.
   - `driverRemoveIsFree(acceptedAt, now)` = `now <= acceptedAt + 10 min`.
   - `driverCancelIsFree(departureAt, now)` = `now <= departureAt − 12 h`.
3. **Refactor without changing behaviour:** in `src/jobs/housekeeping.js`, move the body of the per-driver step of `flagLateCancellers` into an exported `flagDriverIfNeeded(conn, driverId, now)`, which returns `{ ticketId } | null`. `flagLateCancellers` calls it. The phase12 tests must still pass unchanged.
4. `src/services/cancellationService.js`. Every function is one transaction that locks the ride first.
   - **`passengerCancel(bookingId, passengerId, now)`:**
     - `pending` → as B15.
     - `accepted` → `bookingRepo.cancelAccepted(conn, id, 'passenger', 'PASSENGER_CANCELLED', now)` (the seat is returned, and a full ride becomes available). Then: free → `walletRepo.release(passengerId, D)`; late → `walletRepo.forfeitDeposit({ passengerId, driverId, bookingId, now })`.
     - `on_board` or anything else → 409 `CANNOT_CANCEL` (FR10 exception 1).
     - Returns `{ booking, depositRefunded }`. Notifies the driver `BOOKING_CANCELLED_BY_PASSENGER { late }`, and on a forfeit `DEPOSIT_RECEIVED` to the driver.
   - **`driverRemovePassenger(bookingId, driverId, reasonCode, now)`:**
     - The ride is `available` or `full`, otherwise 409 `RIDE_ALREADY_STARTED`. The booking is `accepted`, otherwise 409 `NOT_ACCEPTED`.
     - `cancelAccepted(conn, id, 'driver', reasonCode, now)`. Free → `release(passenger, D)`. Late → `walletRepo.payCompensation({ driverId, passengerId, bookingId, now })`, which releases the deposit and moves 1.00 from the driver to the passenger; the driver's wallet may go negative (UC-24 4a).
     - After a late removal, in the same transaction, `flagDriverIfNeeded(conn, driverId, now)` (F36).
     - Notifies the passenger `PASSENGER_REMOVED { compensation: '1.00' | '0.00' }`.
   - **`driverCancelRide(rideId, driverId, reasonCode, now)`:**
     - The ride is `available` or `full`, otherwise 409 `RIDE_ALREADY_STARTED`. `late = !driverCancelIsFree(departure_at, now)`.
     - `rideRepo.cancel(conn, rideId, 'driver', reasonCode, now)`.
     - Then, for each booking in id order: `accepted` → `cancelAccepted(…, 'driver', 'DRIVER_CANCELLED_RIDE', now)`, plus `payCompensation` if late, else `release`. `pending` → `cancelPending(…, 'driver', 'DRIVER_CANCELLED_RIDE', now)`.
     - If late → `flagDriverIfNeeded`.
     - Notifies each affected passenger `RIDE_CANCELLED { compensation }`, and the admins `admin:flag` when a flag ticket is created.
5. Endpoints:

| Method and path                          | Auth               | Body             | Success                                                                                                                                     | Errors                                              |
| ---------------------------------------- | ------------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| GET `/bookings/:id/cancellation-preview` | passenger owner    | —                | 200 `{ data: { cancellable, free, rule: 'pending' \| 'within_15_min' \| 'nine_hours_before' \| 'late', depositAtRisk: '1.00' \| '0.00' } }` | 404                                                 |
| POST `/bookings/:id/cancel`              | passenger owner    | `{}`             | 200 `{ data: { booking, depositRefunded } }`                                                                                                | 409 `CANNOT_CANCEL`                                 |
| POST `/bookings/:id/remove`              | driver of the ride | `{ reasonCode }` | 200 `{ data: { booking, late, compensation } }`                                                                                             | 409 `RIDE_ALREADY_STARTED`, 409 `NOT_ACCEPTED`, 422 |
| GET `/rides/:id/cancellation-preview`    | driver             | —                | 200 `{ data: { late, affectedPassengers, compensationPerPassenger: '1.00' \| '0.00', compensationTotal } }`                                 | 404                                                 |
| POST `/rides/:id/cancel`                 | driver             | `{ reasonCode }` | 200 `{ data: { ride, late, compensatedBookingIds, cancelledPendingIds } }`                                                                  | 409 `RIDE_ALREADY_STARTED`, 422                     |

6. New catalog types:
   - `PASSENGER_REMOVED`: "The driver removed you from the ride. Deposit refunded{comp}" · "أزالك السائق من الرحلة. تمت إعادة العربون{comp}". `comp` is ", plus 1.00 JOD compensation" or "" (Arabic: "، مع تعويض 1.00 دينار" or "").
   - `RIDE_CANCELLED`: "Your ride on {departure} was cancelled by the driver. Deposit refunded{comp}" · "ألغى السائق رحلتك بتاريخ {departure}. تمت إعادة العربون{comp}"
   - `DEPOSIT_RECEIVED`: "You received a 1.00 JOD deposit for booking #{bookingId}" · "استلمت عربونًا بقيمة 1.00 دينار عن الحجز رقم {bookingId}"
7. New codes: `RIDE_ALREADY_STARTED` 409, `NOT_ACCEPTED` 409.

**Testing** (`tests/api/b17.cancellations.test.js`; `fakeClock`; calls `rebuildTestDb()` in `afterAll`; the 6 consistency checks pass after each case)

- **Passenger, set up with new rides and accepted bookings at chosen clock times:**
  - Accepted 10 min ago, departure in 2 h → free, refunded.
  - Accepted 20 min ago, departure in exactly 9 h → free.
  - Accepted exactly 15 min ago, departure in exactly 60 min → free.
  - Accepted 16 min ago, departure in 3 h → late: the passenger −1.00 (`deposit_forfeit`) and the driver +1.00.
  - On board (seed booking 4) → 409.
- **Seats:** a cancelled seat returns, and a full ride becomes available.
- **Driver removal:** at 10 min → free. At 11 min → the driver −1.00 `compensation`, the passenger +1.00, and the deposit released.
- **Ride cancel:** at exactly 12 h before departure → free, all deposits released, and pending requests cancelled. At 11 h 59 min → each accepted passenger is compensated. The driver's wallet may go negative.
- **Flag:** a driver with 2 earlier late cancellations in the last 30 days (made with the same endpoints) does a third → an open `system_review` ticket with `ride_id` NULL and a description starting `LATE_CANCELLATIONS`, created immediately. A fourth does not create a second ticket.
- **Previews:** they match the outcome of each case.
- **Errors:** removal without `reasonCode` → 422. Cancelling R3 (in progress) → 409 `RIDE_ALREADY_STARTED`.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B18: Ride start and live tracking

**Goal.** UC-26 step 1 and FR16 start rules, plus live driver location over Socket.io (FR11, NFR02), with the distance summed in memory for fares and carbon (FR05: positions are not stored; F4, F50).

**Prerequisites.** B17 (and B6 sockets).

**Steps**

1. **Constants** in `config/rules.js`: `GPS_MIN_INTERVAL_SEC: 4`, `GPS_MAX_ACCURACY_M: 50`, `GPS_MIN_MOVE_KM: 0.01` (F4, F44). `GPS_GAP_MIN` (5) already exists.
2. `src/sockets/tracker.js` `createTracker({ pool, clock, logger })` keeps state in memory per ride: `{ lastPos: [lng, lat] | null, lastAt: Date | null, km: number, gapBookingIds: Set, status: 'in_progress' }`.
   - **`begin(rideId)`:** fresh state, km 0, no gaps.
   - **`ensure(conn, rideId)`:** if no state exists (the server restarted), create it with `km = Number(ride.actual_km ?? 0)` and put **every booking currently `on_board`** on that ride into `gapBookingIds` (F44: a restart counts as a gap). Returns the state, or null when the ride is not `in_progress`.
   - **`handleFix({ rideId, driverId, lng, lat, accuracy }, now)`:**
     1. The ride's `driver_id` must be `driverId` (read once and cached), otherwise `{ ok: false, error: 'NOT_RIDE_DRIVER' }`. The ride must be `in_progress`, otherwise `RIDE_NOT_IN_PROGRESS`. The point must be in Jordan, otherwise `OUTSIDE_JORDAN`.
     2. Throttle: if `lastAt` is less than 4 s ago → `{ ok: true, ignored: 'THROTTLED' }`. If `accuracy > 50` → `{ ok: true, ignored: 'LOW_ACCURACY' }`.
     3. If `lastAt` is more than 5 min ago, add every booking now `on_board` on that ride to `gapBookingIds`.
     4. `d = turf.distance(lastPos, [lng, lat], { units: 'kilometers' })`. If `lastPos` exists and `d >= 0.01`, then `km += d` and `rideRepo.updateActualKm(pool, rideId, km.toFixed(2))`.
     5. Set `lastPos` and `lastAt = now` (server time, not phone time).
     6. Emit `ride:location` `{ rideId, lng, lat, at }` to the room `ride:<id>`.
     7. Return `{ ok: true, km: round2(km) }`.
   - **`kmFor(rideId)`** → `round2(km)` or null. **`lastLocation(rideId)`** → `{ lng, lat, at }` or null.
   - **`onBoard(rideId, bookingId)`:** remove the booking from `gapBookingIds`; it starts clean. **`droppedOff(rideId, bookingId, now)`** → `{ gap }`: true if the booking is in `gapBookingIds`, or `lastAt` is null, or `now − lastAt > 5 min`. Then remove it.
   - **`end(rideId)`:** delete the state.
3. **Socket event** `location:update` (`src/sockets/index.js`): only user sockets. The payload `{ rideId: int, lng, lat, accuracy?: number }` is validated with zod; invalid → ack `{ ok: false, error: 'VALIDATION_FAILED' }`. It calls `tracker.handleFix` and acks the result. The app sends one every 5 s from ride start until the end (F4).
4. `src/services/tripService.js` `startRide({ rideId, driverId, backgroundLocationGranted, now })`:
   1. `backgroundLocationGranted !== true` → 422 `LOCATION_PERMISSION_REQUIRED`.
   2. Lock the ride. Not the driver's → 404. Status not `available` or `full` → 409 `RIDE_NOT_STARTABLE`.
   3. `now` outside `[departure − 15 min, departure + 30 min]` → 422 `START_WINDOW_CLOSED` with `details: { opensAt, closesAt }`. No accepted booking → 422 `NO_ACCEPTED_BOOKING`.
   4. `rideRepo.start` (0 rows → 409 `RIDE_NOT_STARTABLE`). After commit, `tracker.begin(rideId)`. Notify each accepted passenger `RIDE_STARTED`, and send `ride:updated` to the room.
5. Endpoints:

| Method and path           | Auth                                                                                    | Body                                  | Success                                                                                                       | Errors                                                             |
| ------------------------- | --------------------------------------------------------------------------------------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| POST `/rides/:id/start`   | driver                                                                                  | `{ backgroundLocationGranted: true }` | 200 ride                                                                                                      | the codes above                                                    |
| GET `/rides/:id/location` | the ride's driver, or a passenger whose booking on it is `accepted` or `on_board` (F50) | —                                     | 200 `{ data: { lng, lat, updatedAt } }` (the app shows "last updated" when the GPS is lost, FR11 exception 1) | 403 `FORBIDDEN`, 404 `NO_LOCATION_YET`, 409 `RIDE_NOT_IN_PROGRESS` |

6. Also: `ride:join` (B6) refuses passengers whose booking is completed, cancelled or no-show (F50). `deps.tracker` is added to the deps.
7. New catalog type `RIDE_STARTED`: "Your driver has started the ride. Track them live." · "بدأ السائق الرحلة. تابع موقعه مباشرة."
8. New codes: `LOCATION_PERMISSION_REQUIRED` 422, `RIDE_NOT_STARTABLE` 409, `START_WINDOW_CLOSED` 422, `NO_ACCEPTED_BOOKING` 422, `NO_LOCATION_YET` 404, `RIDE_NOT_IN_PROGRESS` 409.
9. `docs/socket-events.md`: `location:update` (payload, ack, the 5-second rate, the throttle), and `ride:location`.

**Testing** (`tests/api/b18.tracking.test.js`; a real server with sockets; `fakeClock`; calls `rebuildTestDb()` in `afterAll`)

- **Start:** a new ride of Layla departing at clock + 20 min with an accepted booking:
  - start → 422 `START_WINDOW_CLOSED`;
  - advance to departure − 15 min → 200 `in_progress`;
  - a ride without accepted bookings in its window → 422 `NO_ACCEPTED_BOOKING`;
  - `backgroundLocationGranted: false` → 422.
- **Tracking:**
  - The driver's socket sends fixes 5 s apart, moving north by 0.0045° of latitude (about 0.50 km) each time. After 4 fixes, `ack.km` is about 1.50 (±0.02), `ride.actual_km` in the database equals the acked km, and the passenger's socket (joined to `ride:<id>`) received 4 `ride:location` events.
  - A fix 2 s later → `THROTTLED`. Accuracy 80 → `LOW_ACCURACY`. A 5 m move → km unchanged, but the event is still emitted.
  - The passenger's socket sending `location:update` → `NOT_RIDE_DRIVER`.
  - `GET /rides/:id/location` → the last point. By an unrelated user → 403.
- **Tracker unit tests** (call the tracker directly):
  - `onBoard`, then a fix 6 min after the previous one → `droppedOff` returns `gap: true`.
  - With fixes every 5 s → `gap: false`.
  - `ensure` with no state, and a booking on board in the database → that booking is a gap.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B19: Passenger progress and ending the ride

**Goal.** UC-26 steps 2–6, FR16, FR21 final fares, FR22 no-show, UC-05 and UC-06 at drop-off and end, and the F26 rule for accepted passengers who never boarded.

**Prerequisites.** B18.

**Steps**

1. **Repository addition** `bookingRepo.cancelAcceptedOnEndedRide(conn, id, now)`:
   - `UPDATE booking SET status = 'cancelled', cancelled_by = 'system', reason_code = 'RIDE_ENDED_NOT_BOARDED', cancelled_at = ? WHERE id = ? AND status = 'accepted'`.
   - The ride lock is already held by the caller. It also runs `UPDATE ride SET seats_available = seats_available + 1 WHERE id = ? AND seats_available < seats_total`, so `seats_match` stays true.
   - Returns affectedRows. The caller releases the deposit (F26).
2. `src/services/tripService.js`, more functions. Each is one transaction that locks the ride first and requires the caller to be the ride's driver and the ride to be `in_progress` (otherwise 409 `RIDE_NOT_IN_PROGRESS`).
   - **`markArrived({ bookingId, lng, lat, now })`:** `bookingRepo.markArrived`. If 0 rows: status not `accepted` → 409 `NOT_ACCEPTED`; `arrived_at` already set → 409 `ALREADY_ARRIVED`; otherwise 422 `TOO_FAR_FROM_PICKUP` with `details.distanceM` (computed with `ST_Distance`) and `details.maxM` 150. Notify the passenger `DRIVER_ARRIVED`.
   - **`markOnBoard({ bookingId, now })`:** `km = tracker.kmFor(rideId) ?? Number(ride.actual_km ?? 0)`, then `bookingRepo.markOnBoard(conn, id, km.toFixed(2))`. 0 rows → 409 `NOT_ARRIVED_YET`. After commit, `tracker.onBoard`. The chat closes on its own, because the booking is no longer `accepted` (FR23).
   - **`markNoShow({ bookingId, now })`:** `bookingRepo.markNoShow`. If 0 rows: not accepted or no arrival → 409 `NOT_ARRIVED_YET`; otherwise 422 `NO_SHOW_TOO_EARLY` with `details.allowedAt = arrived_at + 10 min`. Then `walletRepo.forfeitDeposit` (FR22). Notify the passenger `MARKED_NO_SHOW { disputeUntil: now + 48 h }`, and the driver `DEPOSIT_RECEIVED`.
   - **`dropOff({ bookingId, now })`:**
     1. `{ gap } = tracker.droppedOff(rideId, bookingId, now)`; `kmAtDropoff = gap ? null : (tracker.kmFor(rideId) ?? ride.actual_km)`.
     2. `completion.dropOffRider(conn, { bookingId, kmAtDropoff, now })` (existing). `null` → 409 `NOT_ON_BOARD`.
     3. Notify the passenger `DROPPED_OFF { fare, method }`. For wallet: if `paid` → `FARE_PAID` to both, then `RATE_TRIP` to both; if not paid → `TOP_UP_TO_PAY { fare }` to the passenger. For cash → `CASH_DUE { fare }` to the passenger and `CASH_CONFIRM_REQUEST` to the driver.
   - **`endRide({ rideId, now })`:**
     1. For every `on_board` booking whose `tracker.droppedOff` reports a gap, call `dropOffRider` with `kmAtDropoff: null` first (F44; they are charged by `planned_km`).
     2. Then `completion.completeRide(conn, rideId, 'driver', tracker.kmFor(rideId), now)` (existing: the remaining riders are dropped at the actual km, fares and commission are charged, and fallback notes are added).
     3. For each id in `leftoverAcceptedIds`, `cancelAcceptedOnEndedRide` plus `walletRepo.release(passenger, D)` (F26). Notify those passengers `BOOKING_CANCELLED_NOT_BOARDED`.
     4. After commit, `tracker.end(rideId)`. Send the drop-off notifications as in `dropOff` for each fare, and `ride:updated` to the room.
3. Endpoints (driver):

| Method and path               | Body                                                | Success                                                                                                              | Errors                                                                                   |
| ----------------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| POST `/bookings/:id/arrived`  | `{ lng, lat }` (the driver's current position, F44) | 200 booking                                                                                                          | 409 `RIDE_NOT_IN_PROGRESS`, `NOT_ACCEPTED`, `ALREADY_ARRIVED`; 422 `TOO_FAR_FROM_PICKUP` |
| POST `/bookings/:id/on-board` | `{}`                                                | 200 booking                                                                                                          | 409 `NOT_ARRIVED_YET`                                                                    |
| POST `/bookings/:id/no-show`  | `{}`                                                | 200 booking                                                                                                          | 409 `NOT_ARRIVED_YET`, 422 `NO_SHOW_TOO_EARLY`                                           |
| POST `/bookings/:id/drop-off` | `{}`                                                | 200 `{ data: { booking, fare, paid, fallback } }`                                                                    | 409 `NOT_ON_BOARD`                                                                       |
| POST `/rides/:id/end`         | `{}`                                                | 200 `{ data: { ride, actualKm, fares: [{ bookingId, fare, paid, fallback }], commission, cancelledNotBoardedIds } }` | 409 `RIDE_NOT_IN_PROGRESS`                                                               |

4. New catalog types:
   - `DRIVER_ARRIVED`: "Your driver has arrived at the pickup point" · "وصل السائق إلى نقطة الالتقاء"
   - `MARKED_NO_SHOW`: "You were marked as a no-show. You can dispute this until {disputeUntil}." · "تم تسجيلك كراكب لم يحضر. يمكنك الاعتراض حتى {disputeUntil}."
   - `DROPPED_OFF`: "You have arrived. Your fare is {fare} JOD." · "وصلت إلى وجهتك. أجرتك {fare} دينار."
   - `TOP_UP_TO_PAY`: "Top up your wallet to pay your {fare} JOD fare" · "اشحن محفظتك لدفع أجرتك البالغة {fare} دينار"
   - `CASH_DUE`: "Please pay {fare} JOD in cash and confirm in the app" · "يرجى دفع {fare} دينار نقدًا وتأكيد ذلك في التطبيق"
   - `CASH_CONFIRM_REQUEST`: "Confirm that you received {fare} JOD in cash" · "أكّد استلامك {fare} دينار نقدًا"
   - `RATE_TRIP`: "How was your trip? Rate it now." · "كيف كانت رحلتك؟ قيّمها الآن."
   - `BOOKING_CANCELLED_NOT_BOARDED`: "The ride ended before you boarded. Your deposit was refunded." · "انتهت الرحلة قبل صعودك. تمت إعادة العربون."
5. New codes: `ALREADY_ARRIVED` 409, `TOO_FAR_FROM_PICKUP` 422, `NOT_ARRIVED_YET` 409, `NO_SHOW_TOO_EARLY` 422, `NOT_ON_BOARD` 409, `NOT_IN_PROGRESS` 409 (CompletionError fallback).

**Testing** (`tests/api/b19.trip.test.js`; sockets, `fakeClock`, and the tracker fed with fixes; calls `rebuildTestDb()` in `afterAll`; the 6 consistency checks pass at the end of each case)

- **Set-up:** a new ride (rate from the setting, 3 seats) with 2 accepted wallet passengers and 1 accepted cash passenger, then start it.
- **Arrived:** 149 m from the pickup → 200. 151 m → 422 `TOO_FAR_FROM_PICKUP`. Again → 409 `ALREADY_ARRIVED`.
- **On board:** before arrival → 409 `NOT_ARRIVED_YET`. After arrival → `km_at_pickup` = the tracker km at that moment.
- **No-show:** at arrival + 9 min → 422 with `allowedAt`. At + 10 min → 200, `deposit_forfeit` pair, and `MARKED_NO_SHOW` pushed.
- **Fares:**
  - Passenger A boards at km 0. Fixes move the car. Passenger B boards later and is dropped off.
  - B's `km_at_dropoff` is the tracker km, and B's fare equals `computeFares` over the stored km values (A still riding, assumed to B's drop-off point, as `dropOffRider` does).
  - A wallet passenger with enough balance → `paid` true, payment_status `paid`, and the hold released. A passenger with 0.00 available and a fare of 0.40 → `paid` false, unpaid, and the hold kept (UC-05 5a.1).
- **GPS gap:** a passenger boards, then the next fix comes 6 min later, then drop-off → `km_at_dropoff` NULL, the fare is by `planned_km` capped, `fallback` true, and the ride's `system_review` ticket has the line `GPS_FALLBACK booking <id>`.
- **End:** with one passenger still on board and one accepted who never boarded → the ride is completed with `actual_km` = the tracker km, the on-board passenger is completed, the never-boarded one is `cancelled` with reason `RIDE_ENDED_NOT_BOARDED` and the deposit released, the commission row exists once, and the tracker state is gone.
- **Errors:** ending again → 409. Drop-off on a booking that is not on board → 409.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B20: Payment after the trip, ratings, history

**Goal.** UC-05 after the drop-off: paying from the wallet later, cash confirmations and disputes (FR17). UC-09 and FR12/FR19 ratings (F11). UC-10 history (F48).

**Prerequisites.** B19.

**Steps**

1. **Repository addition** `ratingRepo.pendingForUser(conn, userId, { limit, offset })`:
   - as a passenger: own bookings that are `completed`, `paid` and have `rating_for_driver` NULL;
   - as a driver: bookings on rides the user drove that are `completed`, `paid` and have `rating_for_passenger` NULL;
   - each row has `{ bookingId, role: 'passenger' | 'driver', otherUser: { id, fullName, photoUrl }, completedAt }`, newest first.
2. `src/services/paymentService.js`. Every function is one transaction that locks the ride, then the booking (lock order).
   - **`payNow(bookingId, passengerId, now)`:** `services/payments.payWalletBooking`. `null` → 409 `NOT_PAYABLE` (not a completed, unpaid wallet booking). `paid: false` → 422 `INSUFFICIENT_BALANCE`. When paid → `FARE_PAID` to both, then `RATE_TRIP` to both.
   - **`confirmCash(bookingId, userId, now)`:** if the user is the passenger → `paymentRepo.confirmCashByPassenger`; if the ride's driver → `confirmCashByDriver`; anyone else → 404. `changed: 0` → 409 `CASH_CONFIRM_NOT_ALLOWED`. When the passenger confirms and it isn't paid yet → `CASH_CONFIRM_REQUEST` to the driver. `paid: true` → `FARE_PAID` and `RATE_TRIP` to both.
   - **`reportUnpaid(bookingId, driverId, now)`:** the booking must be cash, completed, unpaid, with `passenger_cash_confirmed_at` set, otherwise 409 `PASSENGER_NOT_CONFIRMED`. Then `services/payments.disputeCash`, which also opens the `cash_dispute` ticket (FR17 exception 1; D11: the deposit stays held). Send `PAYMENT_DISPUTED` to both, and the admin alert `admin:ticket` `{ ticketId, category: 'cash_dispute' }` to `['support']`.
   - **`rate(bookingId, userId, { rating, review })`:** the passenger → `ratingRepo.rateDriver`; the driver → `ratePassenger`. 0 rows → 409 `RATING_NOT_ALLOWED` ("Ratings are allowed once, after the trip is paid"). Reviews can't be edited.
3. Endpoints:

| Method and path                         | Auth                                       | Body                                  | Success                                       | Errors                                        |
| --------------------------------------- | ------------------------------------------ | ------------------------------------- | --------------------------------------------- | --------------------------------------------- |
| POST `/bookings/:id/pay`                | passenger owner                            | `{}`                                  | 200 booking                                   | 409 `NOT_PAYABLE`, 422 `INSUFFICIENT_BALANCE` |
| POST `/bookings/:id/cash/confirm`       | the passenger or the driver of the booking | `{}`                                  | 200 `{ data: { booking, paid } }`             | 409 `CASH_CONFIRM_NOT_ALLOWED`                |
| POST `/bookings/:id/cash/report-unpaid` | driver                                     | `{}`                                  | 200 `{ data: { booking, ticketId } }`         | 409 `PASSENGER_NOT_CONFIRMED`                 |
| POST `/bookings/:id/rating`             | the passenger or the driver                | `{ rating: int 1–5, review?: ≤ 500 }` | 201 `{ data: { bookingId, rating, review } }` | 409 `RATING_NOT_ALLOWED`                      |
| GET `/ratings/pending`                  | user                                       | `page, pageSize`                      | 200 list                                      |                                               |

4. **History (UC-10, F48):** no new endpoint. Check that `GET /bookings/mine?status=past` and `GET /rides/mine?status=past` include the outcome and the fare. `toBooking` already has `status`, `fare` and `paymentStatus`; add `rating.given` and `rating.received`. An empty list is the "No ride history available" case. Document this in OpenAPI.
5. New catalog type `PAYMENT_DISPUTED`: "The cash payment for booking #{bookingId} is disputed. Support will review it within 3 days." · "الدفعة النقدية للحجز رقم {bookingId} محل نزاع، وسيراجعها فريق الدعم خلال 3 أيام."
6. New codes: `NOT_PAYABLE` 409, `CASH_CONFIRM_NOT_ALLOWED` 409, `PASSENGER_NOT_CONFIRMED` 409, `RATING_NOT_ALLOWED` 409.

**Testing** (`tests/api/b20.payments-ratings.test.js`; calls `rebuildTestDb()` in `afterAll`; the 6 consistency checks pass after each money step)

- **Pay later:** seed booking 15 (Rami, unpaid, 1.45) can't be used, because Rami is suspended. Instead, build an unpaid wallet booking for a new passenger through the B19 trip flow with a low balance. `pay` → 422. Top the passenger up with `walletRepo.post`, then `pay` → 200 `paid`.
- **Cash, both confirm:** build a completed cash booking. The passenger confirms → `paid` false, and the driver got `CASH_CONFIRM_REQUEST`. The driver confirms → `paid` true and the hold released. Confirming again → 409.
- **Cash dispute:** another cash booking where only the passenger confirmed. `report-unpaid` → 200 with `ticketId`, `payment_status` `disputed`, and the hold kept. `report-unpaid` before the passenger confirms → 409.
- **Ratings:**
  - Rating a paid booking as the passenger with 5 → 201, and again → 409. Rating before payment → 409. A rating of 6 → 422.
  - `GET /ratings/pending` lists the paid bookings not yet rated, for both roles.
- **History:** `GET /bookings/mine?status=past` for Khaled shows the seed past bookings with `fare` and `paymentStatus`.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B21: Chat

**Goal.** FR23 per-booking text chat between the driver and the passenger, over REST with live delivery over Socket.io (FR11). It is open from acceptance until On Board or the end of the booking.

**Prerequisites.** B20.

**Steps**

1. Endpoints (`routes/chat.routes.js`). The caller must be the booking's passenger or its ride's driver, otherwise 404.

| Method and path               | Body or query                                                | Success                                                                                  | Errors                                                                                                                                      |
| ----------------------------- | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/bookings/:id/messages`  | `after?: id (default 0), limit?: 1–200 (default 100)`        | 200 `{ data: [{ id, senderId, mine, body, sentAt }], meta: { chatOpen } }`, oldest first | 404                                                                                                                                         |
| POST `/bookings/:id/messages` | `{ body: string, trimmed, 1–1000 characters (code points) }` | 201 the message                                                                          | 409 `CHAT_CLOSED` (the booking is not `accepted`), 422 `MESSAGE_TOO_LONG` (more than 1000, FR23 exception), 422 `VALIDATION_FAILED` (empty) |

2. **Send:** `messageRepo.send({ bookingId, senderId, body, now })` (existing; an `INSERT … SELECT` that succeeds only for an accepted booking and a participant). `null` → 409 `CHAT_CLOSED`. A `RangeError` for length → 422 `MESSAGE_TOO_LONG` with `details: { max: 1000, length }`. After commit:
   - emit `chat:message` `{ bookingId, message }` to the rooms `user:<passengerId>` and `user:<driverId>`;
   - push `CHAT_MESSAGE { senderName, preview (first 60 characters) }` to the other participant only.
3. New catalog type `CHAT_MESSAGE`. The text is the user's own message, which is not translated, so this type is the one exception to the bilingual rule: `render` gives the body `"{senderName}: {preview}"` once, without the `" · "` join. Mark it in the catalog with `single: true`, and document the exception in `socket-events.md`.
4. New codes: `CHAT_CLOSED` 409, `MESSAGE_TOO_LONG` 422.

**Testing** (`tests/api/b21.chat.test.js`; real sockets; calls `rebuildTestDb()` in `afterAll`)

- `GET /bookings/5/messages` by Khaled → the 3 seed messages, oldest first, with `mine` set correctly. By Layla → the same. By Sara → 404.
- Khaled posts → 201, Layla's socket receives `chat:message`, and the fake push got `CHAT_MESSAGE` for Layla only.
- 1001 characters → 422 `MESSAGE_TOO_LONG`. 1000 emoji characters → 201 (code points). Only spaces → 422.
- Posting on booking 4 (on board) → 409 `CHAT_CLOSED`. On booking 6 (pending) → 409.
- `after` returns only newer messages.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B22: Support requests and SOS (user side)

> **2026-12-18 (F57): the SOS part of this phase was removed** (route, service, `admin:sos`, `openSos`, `SOS_NOT_AVAILABLE`, `SOS_DEDUP_SEC`, the `sos` category and the ticket location). What follows is the history of what was built.

**Goal.** UC-08 Submit Support Requests (including the no-show dispute within 48 h, FR22) and UC-25 Trigger SOS (FR26, F32).

**Prerequisites.** B21.

**Steps**

1. **Repository additions:**
   - `ticketRepo.listForUser(conn, userId, { limit, offset })`, newest first.
   - `ticketRepo.recentSos(conn, { userId, bookingId, rideId, since })`.
2. **Constant** `SOS_DEDUP_SEC: 120` in `config/rules.js` (F32).
3. New catalog types:
   - `TICKET_RECEIVED`: "We received your request #{ticketId}" · "استلمنا طلبك رقم {ticketId}"
   - `TICKET_RESOLVED` (used in B23): "Your request #{ticketId} was resolved: {resolution}" · "تم حل طلبك رقم {ticketId}: {resolution}"
   - `TICKET_UPDATED` (B23): "Your request #{ticketId} was updated" · "تم تحديث طلبك رقم {ticketId}"
4. Endpoints (`requireUser`):

| Method and path             | Body                                                                                                                                                                                                                                             | Success                                                                                          | Errors                                                                                                                                                             |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST `/support/tickets`     | multipart or JSON: `category` (`ride_dispute`, `payment_issue`, `cash_dispute`, `no_show_dispute`, `account_problem`), `description` (1–5000, trimmed, required, UC-08 4a), `bookingId?`, `rideId?`, file `evidence?` (JPEG, PNG or PDF, ≤ 5 MB) | 201 `{ data: { id, category, priority, status, createdAt } }`. The id is the reference number.   | 404 (a booking or ride that isn't the user's), 422 `NO_SHOW_DISPUTE_WINDOW_CLOSED`, 422 `BOOKING_REQUIRED` (`no_show_dispute` and `cash_dispute` need `bookingId`) |
| GET `/support/tickets/mine` | `page, pageSize`                                                                                                                                                                                                                                 | 200 list `{ id, category, priority, status, createdAt, resolution }`                             |                                                                                                                                                                    |
| GET `/support/tickets/:id`  | —                                                                                                                                                                                                                                                | 200 the user's own ticket (description, status, resolution, `mergedIntoId`)                      | 404                                                                                                                                                                |
| POST `/support/sos`         | `{ bookingId?, rideId?, lng?, lat?, occurredAt?: isoDateTime }` (exactly one of `bookingId` or `rideId`)                                                                                                                                         | 201 `{ data: { ticketId } }`, or 200 with the existing ticket when sent again within 120 s (F32) | 422 `SOS_NOT_AVAILABLE`                                                                                                                                            |

5. **Rules**
   - **A booking or ride on a ticket** must belong to the user: the user is the booking's passenger or its ride's driver, or the ride's driver.
   - **`no_show_dispute`:** the booking's status must be `no_show`, and `ticketRepo.noShowDisputeAllowed(bookingId, now)` must be true (within 48 h), otherwise 422 `NO_SHOW_DISPUTE_WINDOW_CLOSED`. The `rideId` is filled from the booking.
   - **Evidence** is saved as kind `evidence`.
   - **After commit:** `TICKET_RECEIVED` to the user, and `admin:ticket` `{ ticketId, category, priority }` to `['support']`.
   - **SOS (UC-25):**
     - Allowed when the user's booking (given as `bookingId`) is `accepted` or `on_board`, or the user is the driver of `rideId` and it is `in_progress`. Otherwise 422 `SOS_NOT_AVAILABLE`.
     - If `recentSos` finds a ticket from the same user for the same booking or ride created in the last 120 s, return it with 200.
     - Otherwise `ticketRepo.create({ category: 'sos', priority: 'high', location: lng/lat or null (UC-25 4a), description: 'SOS pressed by <passenger|driver> <fullName> at <occurredAt or now, ISO>. Booking <id> / ride <id>.' })`.
     - After commit: `admin:sos` `{ ticketId, userId, rideId, bookingId, location }` to `['support']`.
     - The phone call to 911 happens in the app.
6. New codes: `NO_SHOW_DISPUTE_WINDOW_CLOSED` 422, `BOOKING_REQUIRED` 422, `SOS_NOT_AVAILABLE` 422.

**Testing** (`tests/api/b22.support.test.js`; temp `UPLOAD_DIR`; calls `rebuildTestDb()` in `afterAll`)

- **Tickets:**
  - `account_problem` without a booking → 201, and the support admin socket gets `admin:ticket`.
  - An empty description → 422. With a PNG evidence file → the file is stored.
  - `no_show_dispute` for seed booking 13 (Nour; the no-show was marked 16 minutes before the seed loaded) → 201. With the clock at forfeit time + 49 h → 422 `NO_SHOW_DISPUTE_WINDOW_CLOSED`.
  - Sara attaching booking 5 (Khaled's) → 404.
- **SOS:**
  - Sara on booking 4 (on board) with a location → 201, high priority, and a location stored. The support socket gets `admin:sos`.
  - The same again within 120 s → 200 with the same id. After 121 s → a new ticket.
  - Layla with `rideId` 3 (in progress) → 201. Khaled with `rideId` 4 → 422.
- **Lists:** `GET /support/tickets/mine` for Khaled lists seed tickets 2 and 6.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B23: Support admin: tickets and disputes

**Goal.** UC-20 Handle Support Requests: the queue, ticket details with the evidence (chat, the Arrived position, payments), status changes, merging, resolving (including clearing flags), cash dispute decisions (FR17, D11), and reversals of forfeits, compensation and fares (FR18, FR22, F10).

**Prerequisites.** B22.

**Steps**

1. **Repository additions:**
   - `ticketRepo.queue` gets filters for `category` and `priority`.
   - `walletRepo.rowsForBooking(conn, bookingId, types)`: completed, non-reversed rows of those types for the booking, by id.
2. Endpoints. All need `requireAdmin('support')`.

| Method and path                                         | Body or query                                      | Success                                                                                                                                                                                                                                                                                                        | Errors                                                                                                     |
| ------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| GET `/admin/support/tickets`                            | `status?, category?, priority?, page, pageSize`    | 200 the queue, high priority first, then oldest. Each row adds `decideBy` (`created_at + 3 days`) for `cash_dispute` and `no_show_dispute` (UC-20 4c).                                                                                                                                                         |                                                                                                            |
| GET `/admin/support/tickets/:id`                        | —                                                  | 200 `{ data: { ticket, user: { id, fullName, phone, status }, booking (driver view) \| null, ride \| null, evidenceUrl, location, payments: [ledger rows of the booking], chat: [messages of the booking, if not yet purged], noShowEvidence: { arrivedAt, arrivedPoint, pickupPoint, distanceM } \| null } }` | 404                                                                                                        |
| GET `/admin/support/tickets/:id/evidence`               | —                                                  | 200 file                                                                                                                                                                                                                                                                                                       | 404, 404 `FILE_MISSING`                                                                                    |
| POST `/admin/support/tickets/:id/status`                | `{ status: open \| on_hold \| escalated, reason }` | 200 ticket                                                                                                                                                                                                                                                                                                     | 409 `TICKET_CLOSED`                                                                                        |
| POST `/admin/support/tickets/:id/merge`                 | `{ intoTicketId, reason }`                         | 200 ticket                                                                                                                                                                                                                                                                                                     | 409 `TICKET_CLOSED`, 409 `MERGE_NOT_ALLOWED` (target missing or merged; merging into itself → `IMMUTABLE`) |
| POST `/admin/support/tickets/:id/resolve`               | `{ resolution: 1–1000 }`                           | 200 ticket                                                                                                                                                                                                                                                                                                     | 409 `TICKET_CLOSED`                                                                                        |
| POST `/admin/support/bookings/:id/cash-decision`        | `{ outcome: paid \| defaulted, reason }`           | 200 booking                                                                                                                                                                                                                                                                                                    | 409 `NOT_DISPUTED`                                                                                         |
| POST `/admin/support/bookings/:id/reverse-no-show`      | `{ reason }`                                       | 201 `{ data: { reversalIds } }`                                                                                                                                                                                                                                                                                | 409 `NOTHING_TO_REVERSE`                                                                                   |
| POST `/admin/support/bookings/:id/reverse-compensation` | `{ reason }`                                       | 201                                                                                                                                                                                                                                                                                                            | 409 `NOTHING_TO_REVERSE`                                                                                   |
| POST `/admin/support/bookings/:id/refund-fare`          | `{ reason }`                                       | 201                                                                                                                                                                                                                                                                                                            | 409 `NOTHING_TO_REVERSE`                                                                                   |

3. **Transactions and audit** (each in one transaction with its audit row):
   - **Status:** `ticketRepo.setStatus` (0 rows → 409 `TICKET_CLOSED`). Audit `set_ticket_status`. Notify the user `TICKET_UPDATED`.
   - **Merge:** `ticketRepo.merge`; 0 rows → 409 `MERGE_NOT_ALLOWED`, or `TICKET_CLOSED` when the source is closed. Audit `merge_ticket`. Notify `TICKET_UPDATED` (UC-20 4b).
   - **Resolve:** `ticketRepo.resolve`. Audit `resolve_ticket`. Notify `TICKET_RESOLVED`. Resolving a `system_review` ticket is how Support "clears a flag" (UC-16).
   - **Cash decision:** lock the ride, then the booking. `payment_status` must be `disputed`, otherwise 409 `NOT_DISPUTED`. `paid` → `paymentRepo.markPaid` (releases the hold). `defaulted` → `services/payments.defaultBooking` (forfeit plus debt). Audit `decide_cash_dispute` with `"<outcome>: <reason>"`. Notify both with `FARE_PAID` or `BOOKING_DEFAULTED`. Resolve the booking's open `cash_dispute` ticket with the same text.
   - **Reverse no-show (FR22 exception 2):** the booking's status must be `no_show`. Its two `deposit_forfeit` rows (passenger −1.00 and driver +1.00) without reversals are each reversed with `walletRepo.reverse`. Audit `reverse_no_show_forfeit`. Notify both `NO_SHOW_REVERSED`.
   - **Reverse compensation (FR18 exception):** the booking's two `compensation` rows. Audit `reverse_compensation`.
   - **Refund fare:** the booking's `fare` rows: the passenger's −F row, plus the driver's +F row if there is one. Audit `refund_fare`. Notify the passenger `FARE_REFUNDED`.
   - None of these touch holds. Any of them may leave a balance negative; that is how reversals already work.
4. New catalog types:
   - `BOOKING_DEFAULTED`: "Your fare for booking #{bookingId} was not paid in time. {debt} JOD is now owed from your wallet." · "لم تُدفع أجرة الحجز رقم {bookingId} في الوقت المحدد. أصبح عليك {debt} دينار في محفظتك."
   - `NO_SHOW_REVERSED`: "Support reversed the no-show for booking #{bookingId}" · "ألغى الدعم تسجيل عدم الحضور للحجز رقم {bookingId}"
   - `FARE_REFUNDED`: "Your fare for booking #{bookingId} was refunded" · "تمت إعادة أجرة الحجز رقم {bookingId}"
5. New codes: `TICKET_CLOSED`, `MERGE_NOT_ALLOWED`, `NOT_DISPUTED`, `NOTHING_TO_REVERSE` (all 409).

**Testing** (`tests/api/b23.support-admin.test.js`; calls `rebuildTestDb()` in `afterAll`; the 6 consistency checks pass after each money step)

- **Queue:** SOS ticket 3 comes first. Ticket 2 has `decideBy` set. The finance token → 403.
- **Ticket details:** ticket 2 includes booking 14, `payments`: [] (nothing posted yet), and `chat` []. A dispute about booking 13 created in B22 style shows `noShowEvidence.distanceM` < 150.
- **Cash decision:** on booking 14 with `paid` → `payment_status` paid, Khaled's held balance 3.00 → 2.00, ticket 2 resolved, and an audit row. Again → 409 `NOT_DISPUTED`. A second disputed booking (built as in B20) with `defaulted` → default rows exist.
- **Reversals:**
  - `reverse-no-show` on booking 13 → Nour +1.00 and Layla −1.00, with 2 reversal rows. Again → 409 `NOTHING_TO_REVERSE`.
  - `reverse-compensation` on booking 9 (seed compensation 16/17, not reversed) → done. On booking 10 (already reversed) → 409.
  - `refund-fare` on booking 1 → Sara +1.35 and Layla −1.35.
- **Ticket changes:**
  - Merging ticket 5 (resolved) → 409 `TICKET_CLOSED`.
  - Merging a new ticket into 2 → merged and `TICKET_UPDATED` pushed.
  - Resolving system_review ticket 1 → resolved with `resolved_by` 2.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B24: Support admin: users and force-cancel

**Goal.** UC-16 Manage Users: list, search and view; suspend, reinstate and ban, with their effects on rides, bookings and the wallet (FR02, F8). Force-cancelling any ride, including one in progress (FR02, F5).

**Prerequisites.** B23.

**Steps**

1. **Repository additions:**
   - `userRepo.search(conn, { q, status, isDriver, limit, offset })`. `q` matches `full_name LIKE %q%`, the phone as normalised, or the id when it is numeric. Never returns deleted users unless `status=deleted`.
   - `rideRepo.cancelInProgress(conn, rideId, reason, now)`: `UPDATE ride SET status = 'cancelled', cancelled_by = 'support', cancel_reason = ?, cancelled_at = ? WHERE id = ? AND status = 'in_progress'`.
   - `bookingRepo.cancelOnBoard(conn, id, by, reason, now)`: locks the ride first, then `UPDATE booking SET status = 'cancelled', cancelled_by = ?, reason_code = ?, cancelled_at = ? WHERE id = ? AND status = 'on_board'`, then returns the seat as `cancelAccepted` does.
   - `rideRepo.listByDriver` is reused. `bookingRepo.listForPassenger` is reused.
2. `src/services/moderationService.js`:
   - **`suspend(userId, adminId, reason, now)`, in one transaction:**
     1. Lock the user. `status` must be `active`, otherwise 409 `INVALID_ACCOUNT_STATE`.
     2. `userRepo.setStatus('suspended')` (bumps `token_version`).
     3. If the user has a driver profile: `services/suspension.cancelUpcomingRidesOfDriver(conn, userId, now)` (O11; system, `driver_suspended`, full refunds).
     4. For the user's own bookings: `pending` → `bookingRepo.cancelPending(conn, id, 'system', 'ACCOUNT_SUSPENDED', now)`; `accepted` → `cancelAccepted(…, 'system', 'ACCOUNT_SUSPENDED', now)` plus `walletRepo.release(D)`. `on_board` is left alone (the ride may finish).
     5. Audit `suspend_user` with the reason.
     6. Notifications: `ACCOUNT_SUSPENDED` push to the user, then `{ to: 'disconnect', userId }`; `RIDE_CANCELLED_DRIVER_SUSPENDED` to every affected passenger (the existing type from `suspension.js`); `BOOKING_CANCELLED_BY_SYSTEM` to the drivers of the user's cancelled accepted bookings.
   - **`ban(userId, adminId, reason, now)`:** the same, but from `active` or `suspended`, with status `banned` and audit `ban_user`. The wallet is frozen by the status: `hold` and `requestWithdrawal` need `active`. Finance pays out later (B12, F9). Notify `ACCOUNT_BANNED`.
   - **`reinstate(userId, adminId, reason)`:** `status` must be `suspended` (a banned account → 409 `BAN_IS_PERMANENT`). `setStatus('active')`. Audit `reinstate_user`. Notify `ACCOUNT_REINSTATED`. The driver role is unchanged: if `driver_status` is `suspended` because of the re-verification sweep, it still needs a renewal.
   - **`forceCancelRide(rideId, adminId, reason, now)`, in one transaction, locking the ride:**
     - `available` or `full` → `rideRepo.cancel(conn, rideId, 'support', reason.slice(0, 100), now)`.
     - `in_progress` → `rideRepo.cancelInProgress`.
     - Anything else → 409 `RIDE_NOT_CANCELLABLE`.
     - Bookings: `accepted` → `cancelAccepted(…, 'support', 'SUPPORT_CANCELLED', now)` plus `release`. `on_board` → `cancelOnBoard(…, 'support', 'SUPPORT_CANCELLED', now)` plus `release`. `pending` → `cancelPending(…, 'support', 'SUPPORT_CANCELLED', now)`.
     - No fare, no commission, no compensation, and not a late cancellation (F5).
     - Audit `force_cancel_ride` with the full reason. After commit, `tracker.end(rideId)`. Notify each passenger `RIDE_CANCELLED_BY_SUPPORT`, the driver `RIDE_CANCELLED_BY_SUPPORT`, and `ride:updated` to the room.
3. Endpoints. All need `requireAdmin('support')`.

| Method and path                      | Body or query                            | Success                                                                                                                                                                            | Errors                                          |
| ------------------------------------ | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| GET `/admin/users`                   | `q?, status?, isDriver?, page, pageSize` | 200 list `{ id, fullName, phone, status, isDriver, driverStatus, balance, createdAt }`                                                                                             |                                                 |
| GET `/admin/users/:id`               | —                                        | 200 `{ data: { user (toMe plus failedLogins), driverProfile, recentBookings (20), recentRides (20), recentTransactions (20), openTickets, flags: [open system_review tickets] } }` | 404 ("User not found", UC-16 3a)                |
| POST `/admin/users/:id/suspend`      | `{ reason }`                             | 200 `{ data: { user, cancelledRideIds, cancelledBookingIds } }`                                                                                                                    | 409 `INVALID_ACCOUNT_STATE`                     |
| POST `/admin/users/:id/reinstate`    | `{ reason }`                             | 200                                                                                                                                                                                | 409 `BAN_IS_PERMANENT`, `INVALID_ACCOUNT_STATE` |
| POST `/admin/users/:id/ban`          | `{ reason }`                             | 200                                                                                                                                                                                | 409 `INVALID_ACCOUNT_STATE`                     |
| GET `/admin/rides/:id`               | —                                        | 200 the driver view of the ride plus every booking                                                                                                                                 | 404                                             |
| POST `/admin/rides/:id/force-cancel` | `{ reason }`                             | 200 `{ data: { ride, cancelledBookingIds } }`                                                                                                                                      | 409 `RIDE_NOT_CANCELLABLE`                      |

4. New catalog types:
   - `ACCOUNT_SUSPENDED`: "Your account was suspended: {reason}" · "تم إيقاف حسابك: {reason}"
   - `ACCOUNT_BANNED`: "Your account was banned: {reason}" · "تم حظر حسابك: {reason}"
   - `ACCOUNT_REINSTATED`: "Your account is active again" · "أصبح حسابك نشطًا من جديد"
   - `RIDE_CANCELLED_DRIVER_SUSPENDED`: "Your ride was cancelled because the driver can no longer drive. Deposit refunded." · "أُلغيت رحلتك لأن السائق لم يعد مسموحًا له بالقيادة. تمت إعادة العربون."
   - `RIDE_CANCELLED_BY_SUPPORT`: "Your ride was cancelled by EcoRide Support. Deposit refunded." · "ألغى فريق دعم EcoRide رحلتك. تمت إعادة العربون."
   - `BOOKING_CANCELLED_BY_SYSTEM`: "A passenger's booking was cancelled by EcoRide" · "ألغت EcoRide حجز أحد الركاب"
5. New codes: `INVALID_ACCOUNT_STATE`, `BAN_IS_PERMANENT`, `RIDE_NOT_CANCELLABLE` (all 409).

**Testing** (`tests/api/b24.moderation.test.js`; calls `rebuildTestDb()` in `afterAll`; the 6 consistency checks pass after each case)

- **Search:** `GET /admin/users?q=Layla` → user 1. `q=+962791000004` → user 4. `GET /admin/users/999` → 404.
- **Suspend Layla (1):**
  - R4 is cancelled by `system` with `driver_suspended`. Khaled's booking 5 is cancelled with the deposit released (Khaled's held 3.00 → 2.00). Nour's pending 6 is cancelled and released.
  - R3 (in progress) is untouched.
  - Layla's token → 401. Login → 403 `ACCOUNT_SUSPENDED`. An audit row exists.
  - The passengers got `RIDE_CANCELLED_DRIVER_SUSPENDED`.
- **Reinstate:** reinstating Layla → active, and login works. Reinstating Dana (banned) → 409 `BAN_IS_PERMANENT`.
- **Ban Khaled:** his live bookings are cancelled and released, and his status is `banned`. The B12 payout is now possible once nothing is held.
- **Force-cancel:**
  - R5 (full) → cancelled by `support`, accepted bookings 7 and 8 refunded.
  - R3 (in progress, Sara on board in booking 4) → the ride is cancelled, booking 4 is `cancelled` with reason `SUPPORT_CANCELLED`, Sara's deposit is released, no fare or commission rows are posted, and the tracker state is cleared.
  - A completed ride → 409.

**Done when** all tests pass, and docs and lint pass.

---

### Phase B25: Reports and dashboard counters

**Goal.** UC-19 Generate Reports (FR05): Revenue, Active Users, Completed Rides and Carbon Reduction, with role rules. Live dashboard counters for the admin badges (UC-11, F44).

**Prerequisites.** B24.

**Steps**

1. **Range:** query `from` and `to` as Jordan dates (`YYYY-MM-DD`, `from <= to`). Use `[ammanDayRange(from).startUtc, ammanDayRange(to).endUtc)`. Otherwise 422 `INVALID_RANGE`.
2. Endpoints (the existing `reportRepo` and `services/carbon.js`):

| Method and path                      | Roles                | Success                                                                                                                                                                                                                                                                                         |
| ------------------------------------ | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/admin/reports/revenue`         | finance, super_admin | `{ data: { from, to, revenue, gross, reversed, ridesCharged, reversals, noData } }` (money as strings)                                                                                                                                                                                          |
| GET `/admin/reports/active-users`    | any admin            | `{ data: { from, to, windowStart (to − 12 months), windowEnd, activeUsers, noData } }`. Uses `reportRepo.activeUsers(endUtc)` (O2).                                                                                                                                                             |
| GET `/admin/reports/completed-rides` | any admin            | `{ data: { from, to, total, byVehicleType: { electric, hybrid }, noData } }`                                                                                                                                                                                                                    |
| GET `/admin/reports/carbon`          | any admin            | `{ data: { from, to, factors: { ef_petrol, ef_hybrid, ef_electric }, totals: { rides, actualKm, passengerKm, personKm, baselineKg, actualKg, avoidedKg, co2PerPersonKm, petrolFactor, percentBelowPetrol }, rides: [first 100 per-ride rows], noData } }` (factors in force when it runs, FR05) |
| GET `/admin/dashboard/counts`        | any admin            | `{ data: { pendingVerificationItems, pendingTopups, overdueTopups, pendingWithdrawals, openTickets, openSos, openDisputes } }`                                                                                                                                                                  |

`noData` is true when the range has no rows (UC-19 4a). A failure is logged and gives 500 (UC-19 4b). 3. `src/services/countsService.js` `counts(conn, now)` with simple `COUNT` queries:

- verification items = distinct drivers with pending documents;
- top-ups and withdrawals pending; overdue = pending top-ups older than 4 h;
- tickets with status open, on_hold or escalated; SOS among them; disputes = `cash_dispute` plus `no_show_dispute` among them.

**Notifier hook:** whenever `dispatch` handles any `to: 'admins'` item, or after these admin actions (approve or reject an item, top-up, withdrawal, or ticket), the notifier recomputes the counts at most once per second (a trailing debounce) and emits `admin:counts` to `admin:all`. 4. New code: `INVALID_RANGE` 422.

**Testing** (`tests/api/b25.reports.test.js`)

- **Revenue** for 2026-09-01 to 2026-11-30 → revenue "0.50" (seed commissions 12, 15, 22, 23 and 27), `ridesCharged` 5, reversals 0. Support's token → 403. Super's token → 200.
- **Completed rides**, same range → total 5, electric 1, hybrid 4.
- **Carbon**, same range: the totals equal `carbonReport` for the same UTC range. The FR21 ride (1) has `avoidedKg` 6.9 (Phase 13 numbers).
- **Active users:** the value equals `reportRepo.activeUsers(endUtc)`.
- A range in 2025 → `noData` true and zeros. `from > to` → 422.
- **Counts** on the seed: `pendingVerificationItems` 2 (drivers 2 and 5), `pendingTopups` 1, `pendingWithdrawals` 1, `openTickets` 4 (tickets 1–4), `openSos` 1, `openDisputes` 1.
- An admin socket receives `admin:counts` after a top-up is submitted (B11 endpoint).

**Done when** all tests pass, and docs and lint pass.

---

### Phase B26: Scheduler

**Goal.** Wire the 10 existing job functions to node-cron (X4 §1.4.2), send the notifications they return, cancel accepted passengers who never boarded when a ride is auto-ended (F26), and use the agreed run times (F41).

**Prerequisites.** B25.

**Steps**

1. `npm install --save-exact node-cron@4.6.0`. `SCHEDULER_ENABLED` (default `true`) goes in `loadAppConfig` and `.env.example`.
2. **Change `src/jobs/rides.js` `autoEndRides`.** After `completeRide`, for each id in `result.leftoverAcceptedIds`, call `bookingRepo.cancelAcceptedOnEndedRide(conn, id, now)` (B19) and `walletRepo.release(passengerId, D)`. Return `cancelledNotBoarded: [{ bookingId, passengerId }]` per ride. The existing phase12 tests must still pass; add one test case for this.
3. `src/jobs/scheduler.js` `createScheduler({ pool, clock, notifier, tracker, logger })`:
   - **Schedules** (`timezone: 'Asia/Amman'`):
     - `minute` → `'* * * * *'`;
     - `hour` → `'5 * * * *'`;
     - `day` → `'30 3 * * *'` (03:30 in Jordan, when the UTC date equals the Jordan date, F41);
     - `night` (`purgeOtp`) → `'30 2 * * *'`.
   - **`runJob(name)`:** if that job is already running, log "skipped: still running" and return `{ skipped: true }`. Otherwise `now = clock.now()`, `result = await job.run(pool, now)`, `notifier.dispatch(toNotifications(name, result))`, and log `{ job, affected, ms }`. Errors are logged and never crash the process.
   - **`start()`** registers each job with `cron.schedule(expr, () => runJob(name), { timezone, name })`. **`stop()`** stops them all.
4. `src/jobs/notifications.js` `toNotifications(name, result)` (it may read the database for passenger ids):

| Job                     | Notifications                                                                                                                                                                                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `expireRequests`        | `BOOKING_EXPIRED` to each passenger of `bookingIds`                                                                                                                                                                                                        |
| `expireRides`           | to passengers of `compensatedBookingIds`: `RIDE_EXPIRED { compensation: '1.00' }`; of `cancelledPendingIds`: `RIDE_EXPIRED { compensation: '0.00' }`; to the driver: `RIDE_EXPIRED_DRIVER`                                                                 |
| `autoEndRides`          | driver: `RIDE_AUTO_ENDED`; each fare: the same drop-off notifications as B19; `cancelledNotBoarded`: `BOOKING_CANCELLED_NOT_BOARDED`; also `tracker.end(rideId)`                                                                                           |
| `rideReminders`         | `DEPARTURE_SOON` (driver and passengers), `DEPARTURE_NOW` (driver and passengers), `END_RIDE_PROMPT` (driver)                                                                                                                                              |
| `defaultUnpaid`         | `BOOKING_DEFAULTED { debt }` to each defaulted passenger; `FARE_PAID` and `RATE_TRIP` for `paidBookingIds`                                                                                                                                                 |
| `autoPaidCash`          | `FARE_PAID` and `RATE_TRIP` to both sides                                                                                                                                                                                                                  |
| `flagLateCancellers`    | `admin:flag { driverId, ticketId }` to `['support']`                                                                                                                                                                                                       |
| `reverificationSweep`   | `REVERIFY_REMINDER { days, date }` to each driver in `reminders`; `DRIVER_ROLE_SUSPENDED` to each suspended driver plus `admin:verification_item` to `['verification']`; each item of `notifications` (`RIDE_CANCELLED_DRIVER_SUSPENDED`) to its passenger |
| `purgeChat`, `purgeOtp` | none                                                                                                                                                                                                                                                       |

5. New catalog types:
   - `RIDE_EXPIRED`: "Your ride did not start and was cancelled. Deposit refunded{comp}" · "لم تبدأ رحلتك وتم إلغاؤها. تمت إعادة العربون{comp}"
   - `RIDE_EXPIRED_DRIVER`: "Your ride expired because it was not started" · "انتهت رحلتك لأنها لم تبدأ"
   - `RIDE_AUTO_ENDED`: "Your ride was ended automatically" · "تم إنهاء رحلتك تلقائيًا"
   - `DEPARTURE_SOON`: "Your ride leaves in 15 minutes" · "تنطلق رحلتك بعد 15 دقيقة"
   - `DEPARTURE_NOW`: "It's departure time" · "حان موعد الانطلاق"
   - `END_RIDE_PROMPT`: "Have you arrived? End the ride." · "هل وصلت؟ أنهِ الرحلة."
   - `REVERIFY_REMINDER`: "Renew your driving documents within {days} days (by {date})" · "جدّد وثائق القيادة خلال {days} يومًا (قبل {date})"
   - `DRIVER_ROLE_SUSPENDED`: "Your driver role is suspended until your renewed documents are approved" · "تم إيقاف دور السائق حتى تتم الموافقة على وثائقك المجددة"
6. `server.js`: when `SCHEDULER_ENABLED` is true, `createScheduler(...).start()` after listening, and `stop()` on shutdown.

**Testing** (`tests/api/b26.scheduler.test.js`; jobs run through `runJob` with `fakeClock` on the test pool; calls `rebuildTestDb()` in `afterAll`. No real minute is waited for.)

- `cron.validate` is true for the 4 expressions, and every job in `JOBS` has a schedule.
- **expireRequests:** with the clock past booking 6's expiry → it is `expired`, and Nour gets `BOOKING_EXPIRED`.
- **autoEndRides:** with the clock past R3's `departure + est + 120 min` → R3 is completed by `system`, Sara gets the drop-off notification, Layla gets `RIDE_AUTO_ENDED`, and the tracker state for R3 is cleared. A ride with an accepted passenger who never boarded → that booking is cancelled with `RIDE_ENDED_NOT_BOARDED` and its deposit released.
- **rideReminders:** a ride departing at clock + 15 min → `DEPARTURE_SOON` to the driver and the accepted passengers.
- **reverificationSweep:** set Layla's date to clock date + 30 days → `REVERIFY_REMINDER { days: 30 }`. Set it to yesterday → suspended, `DRIVER_ROLE_SUSPENDED`, R4 cancelled, and passengers notified.
- **No overlap:** two `runJob('expireRides')` calls at the same time → one returns `{ skipped: true }`.
- A job that throws → logged, and `runJob` resolves.
- The 6 consistency checks pass after each job.

**Done when** all tests pass, and docs and lint pass. Then start `npm run dev` for 2 minutes against `ecoride` with the owner's agreement (it changes due rows there); otherwise against `DB_NAME=ecoride_test`. The log shows the minute jobs running once per minute.

---

### Phase B27: WhatsApp Cloud API sender

**Goal.** Send OTP codes through Meta's WhatsApp Cloud API, called directly by the backend (X4 §1.4.4, NFR03, UC-01).

**Prerequisites.** B26 and **M7**. If M7 is not done, STOP and give the owner these steps, then wait:

1. Go to developers.facebook.com, create a developer account and a **Business** app, and add the **WhatsApp** product.
2. In WhatsApp → API Setup, note the **test phone number** and its **Phone number ID**, and add up to 5 recipient phone numbers (each verified by a code on that phone).
3. In Business Settings → Users → System users, create a system user with the role Admin. Assign the app with full control, and generate a **permanent token** with the `whatsapp_business_messaging` and `whatsapp_business_management` permissions.
4. In WhatsApp Manager → Message templates, create a template in the **Authentication** category with a **copy code** button, for example the name `ecoride_otp`, language `en` (or `ar`), and wait for it to be approved.
5. Put these in `.env` (the agent never prints them): `WHATSAPP_API_VERSION=v23.0` (or the version API Setup shows), `WHATSAPP_PHONE_NUMBER_ID=`, `WHATSAPP_ACCESS_TOKEN=`, `WHATSAPP_TEMPLATE_NAME=ecoride_otp`, `WHATSAPP_TEMPLATE_LANG=en`.

If M7 is still not possible, ask the owner whether to do B28 and B29 first (F25).

**Steps**

1. `src/integrations/otp/whatsapp.js` `createWhatsAppSender({ apiVersion, phoneNumberId, accessToken, templateName, templateLang, baseUrl = 'https://graph.facebook.com', timeoutMs = 10000 })`:
   - `send({ phone, code })` → `POST <baseUrl>/<apiVersion>/<phoneNumberId>/messages`, with the headers `Authorization: Bearer <token>` and `Content-Type: application/json`. The body:
     ```json
     {
       "messaging_product": "whatsapp",
       "to": "9627XXXXXXXX",
       "type": "template",
       "template": {
         "name": "<templateName>",
         "language": { "code": "<templateLang>" },
         "components": [
           {
             "type": "body",
             "parameters": [{ "type": "text", "text": "12345" }]
           },
           {
             "type": "button",
             "sub_type": "url",
             "index": "0",
             "parameters": [{ "type": "text", "text": "12345" }]
           }
         ]
       }
     }
     ```
   - `to` is the phone without the `+`.
   - 2xx with `messages[0].id` → resolve. Anything else, or a timeout → throw, so `otpService` answers 503 `OTP_SEND_FAILED`. Log the HTTP status and `error.code` only, never the token or the code.
2. `loadAppConfig`: `OTP_TRANSPORT=whatsapp` now needs the 5 keys. Remove the B4 "not built yet" error. In production, `whatsapp` is the only allowed transport.
3. `scripts/smoke-whatsapp.js` (`"smoke:whatsapp": "node scripts/smoke-whatsapp.js"`): `npm run smoke:whatsapp -- +9627XXXXXXXX` sends a random code with the real settings to one of the owner's test recipients, and prints "sent, message id …" or the error.
4. `tests/fakes/whatsappServer.js` (Part C10).

**Testing** (`tests/api/b27.whatsapp.test.js`, against the fake Graph server)

- The request path, the method, the `Authorization` header, `to` without `+`, and the template name, language and code in both components are exactly as above.
- A 400 answer with an error code → the sender throws, and `/auth/register` answers 503 `OTP_SEND_FAILED`. A timeout (fake delay over `timeoutMs` = 200 ms in the test) → 503.
- `loadAppConfig` with `OTP_TRANSPORT=whatsapp` and a missing token → throws, naming the key.
- **Manual (the owner watches):** `npm run smoke:whatsapp -- <a verified test number>`. The owner confirms the code arrived on WhatsApp. Then set `OTP_TRANSPORT=whatsapp` in `.env` and register once through `/auth/register` from `curl` to a test number.

**Done when** the tests pass, the owner confirms a real code arrived, and docs and lint pass.

---

### Phase B28: Load test, coverage and documentation check

**Goal.** Verify NFR02 (95% of search and booking responses within 3 s with 100 concurrent users, using k6) at the NFR06 data scale, NFR05 coverage (at least 60% lines, service layer included), and that the API documentation is complete for the frontend.

**Prerequisites.** B27 (or B26, if the owner moved B27, F25), M6, and the maps containers running.

**Steps**

1. `scripts/load-setup.js` (`"load:setup": "node scripts/load-setup.js ecoride_test"`). It refuses any database except `ecoride_test`, like `load-volume.js`.
   - Run after `npm run db:volume`.
   - Creates 100 active users `+96278900NNNN` with 50.00 JOD each, through the ledger with `walletRepo.post` as a completed top-up with reference `LOAD-<n>`.
   - Creates 20 approved drivers with 10 rides each, departing tomorrow in Jordan time along the Amman routes that `load-volume.js` uses, with seats 3.
   - Signs one user token per user into `load/tokens.json` (git-ignored; add `code/backend/load/tokens.json` to `.gitignore`).
   - Writes `load/searches.json`, 50 pickup and drop-off pairs that match those rides.
2. `load/search-booking.js` (k6):
   - `scenarios.main`: `executor: 'constant-vus'`, `vus: 100`, `duration: '3m'`, after a `ramping-vus` warm-up of 30 s up to 100.
   - Each iteration picks this VU's token and a random search pair:
     - `GET /api/v1/rides/search?...&date=<tomorrow>`, tagged `name:search`;
     - then, in 1 iteration out of 5, `POST /api/v1/bookings` for the first result (tagged `name:book`), and `POST /api/v1/bookings/:id/cancel` (tagged `name:cancel`), so pending limits are never reached;
     - `sleep(1)`.
   - `thresholds`: `'http_req_duration{name:search}': ['p(95)<3000']`, `'http_req_duration{name:book}': ['p(95)<3000']`, `'http_req_failed': ['rate<0.01']`.
3. **Run:**
   1. `npm run db:reset -- ecoride_test --seed`, `npm run db:volume`, `npm run load:setup`.
   2. Start the server against the test database without the scheduler. In bash: `DB_NAME=ecoride_test SCHEDULER_ENABLED=false NODE_ENV=production OTP_TRANSPORT=whatsapp npm start`. If B27 was skipped, use `NODE_ENV=development OTP_TRANSPORT=console` instead and note it in the results.
   3. In a new terminal: `k6 run load/search-booking.js` (or `"C:\Program Files\k6\k6.exe" run load/search-booking.js`).
   4. Then stop the server and run `npm run db:reset -- ecoride_test --seed`.
4. Write `load/RESULTS.md`: the date, the machine, the data volume, and the k6 summary (p50, p95 and p99 per tag, the error rate, requests per second), plus a yes/no for each threshold. If a threshold fails, find the slow query with `EXPLAIN` and fix it only with an index the plan shows is missing. That is a schema change, so ask the owner first. Then run again.
5. **Coverage:** in `jest.config.js`, add the remaining folders to `collectCoverageFrom` (`src/notifications`, `src/sockets`, `src/integrations`, `src/serializers`). Run `npm run test:coverage`. The global line coverage must be at least 60% (NFR05). Also report the `src/services` line coverage on its own, which must also be at least 60%.
6. **Documentation check:**
   - The docs test passes.
   - Every OpenAPI operation has at least one request example (when it has a body) and one response example.
   - `docs/socket-events.md` lists every event and type.
   - `README.md` is complete: setup, env keys, scripts, how the Expo app and the Vite dashboard connect (the base URL `http://<LAN IP>:3000/api/v1`, Socket.io with `auth.token`, CORS for the dashboard origin), and the native FCM token note.
7. `npm run lint`: 0 errors.

**Testing:** k6 passes its thresholds, `npm run test:coverage` passes, and `npm test` passes.

**Done when** `load/RESULTS.md` shows every threshold passed, coverage is at least 60% overall and in `src/services`, and docs and lint pass.

---

### Phase B29: End-to-end user flows

**Goal.** Prove the main user journeys work from start to finish through the real HTTP server and Socket.io, as the Expo app and the admin dashboard will use them.

**Prerequisites.** B28.

**Steps**

1. `tests/helpers/e2e.js`:
   - `startStack()`: a real `http` server on port 0 with `createApp` plus `attachSockets` plus a tracker plus a scheduler runner (`runJob`, not cron), using the test pool, `fakeClock`, the fake OTP and push senders, and the fake maps server (all approved, F16). Returns `{ baseUrl, api (supertest agent), socket(token), clock, runJob, push, otp, stop }`.
   - Helpers `registerUser(name, phone)`, `loginAdmin(username)` and `expectChecksClean()`.
2. One file per flow in `tests/e2e/`. Each file calls `rebuildTestDb()` in `afterAll` and checks the 6 consistency queries at the end.
   1. **`passenger-onboarding`** (UC-01, 02, 07, FR03): register, verify, log in, upload a photo, submit a top-up with proof; Finance sees it in the queue and approves; the wallet shows the balance; a push arrives.
   2. **`driver-onboarding`** (UC-15, 18, 12, FR13): a user applies; Verification approves; mode switch; top-up to ≥ 5.00 approved; ride creation succeeds; with 4.00 available it is refused.
   3. **`wallet-trip`** (UC-03, 14, 26, 05, 06, 09, 10, FR11, FR21, FR23):
      - Two passengers search and request; the driver accepts both; they chat over the socket.
      - Start: both passengers' sockets receive `ride:location`. Arrived, on board, drop-off with fares charged.
      - End: commission charged; both rate each other; the history lists it.
      - The revenue and carbon reports include the ride.
   4. **`cash-dispute`** (FR17, UC-20): a cash trip; the passenger confirms; the driver reports unpaid; the ticket is in the Support queue; Support decides `paid`; the hold is released.
   5. **`cancellations`** (UC-04, UC-24, FR10, FR18): a late passenger cancel forfeits the deposit; a late driver removal compensates; a third late action creates a flag ticket visible in the Support queue.
   6. **`no-show-dispute`** (FR22): arrived, 10 minutes later no-show, the passenger disputes within 48 h; Support views the chat and Arrived evidence and reverses the forfeit.
   7. **`default-recovery`** (FR09 exception 2): a wallet passenger can't pay; `runJob('defaultUnpaid')` 24 h later (clock advanced) defaults the booking; the balance is negative; requests are refused; a top-up is approved, the debt is recovered, and the driver is credited.
   8. **`reverification`** (FR01, UC-18 1a): sweep reminders at 30 days; the clock passes the date; the sweep suspends the driver and cancels the upcoming ride with refunds; a renewal is approved; the driver can create rides again.
   9. **`moderation`** (UC-16, FR02): Support bans a driver with an upcoming ride; the passengers are refunded; Finance pays out the banned driver's balance; force-cancelling an in-progress ride refunds everyone.
   10. **`sos`** (UC-25): during a ride the passenger presses SOS; the Support admin socket gets `admin:sos`; the ticket is first in the queue.
   11. **`account-deletion`** (UC-23, UC-21): a passenger withdraws their balance; Finance completes it; the passenger deletes the account with an OTP; the phone can register again.
   12. **`super-admin`** (FR04, UC-11, FR05): create an admin; change a rate (a new ride copies it, an old ride keeps its own); send a maintenance broadcast; the audit log shows every admin action of the flow; a role violation is refused and audited.
3. `npm run test:e2e` = `jest tests/e2e`. `npm test` runs everything, including e2e.
4. **Final documentation:**
   - Update `CLAUDE.md` with the backend's state, the commands, the layout and the key rules (lock order, `req.now`, notifications after commit).
   - Update `code/backend/README.md`.
   - Fill in this file's progress table and mark the roadmap complete.

**Testing:** `npm run test:e2e` (12 files pass), `npm test` (every DB, API and e2e file passes), `npm run test:coverage` (≥ 60%), `npm run lint` (0 errors), `npm run smoke:maps` and `npm run smoke:fcm` (pass). `npm run smoke:whatsapp` too if B27 is done.

**Done when** everything above passes and the owner approves. The backend is then ready for the Expo app, the Vite dashboard, and the separate deployment roadmap (F17).

---

## Part E. Coverage of the requirements

Each row lists the phases that build or test the item. "DB" means the finished database layer (`database-roadmap.md`), which these phases call.

### Functional requirements

| ID   | Name                                    | Phases                                                                                             |
| ---- | --------------------------------------- | -------------------------------------------------------------------------------------------------- |
| FR01 | Driver Verification & Onboarding        | B8, B9, B14 (departure-date rule), B26 (reminders, suspension), B29                                |
| FR02 | User & Ride Management                  | B24, B12 (banned payout), B23 (disputes), B29                                                      |
| FR03 | Wallet & Financial Operations           | B1 (O14), B11, B12, B19 (commission), B29                                                          |
| FR04 | Role-Based Access Control               | B3, B9, B10, B12, B23, B24, B25, B29                                                               |
| FR05 | Reporting, Logging & Retention          | B25 (reports), B3 to B24 (audit rows), B10 (audit log view), B18 (no GPS stored), B26 (chat purge) |
| FR06 | Passenger Registration & Authentication | B4, B5, B7 (photo, rating)                                                                         |
| FR07 | Ride Discovery & Booking                | B15                                                                                                |
| FR08 | Booking Constraints                     | B15, B16 (overlap cancel on accept)                                                                |
| FR09 | Passenger Payment & Wallet              | B15 (hold), B16, B19, B20, B26 (default), B12 (auto-pay on top-up)                                 |
| FR10 | Passenger Cancellation                  | B15 (pending), B17                                                                                 |
| FR11 | Trip Participation & Communication      | B6, B18, B21                                                                                       |
| FR12 | Passenger Rating                        | B20                                                                                                |
| FR13 | Driver Registration & Onboarding        | B8, B14 (minimum balance), B7 (mode switch)                                                        |
| FR14 | Driver Ride Creation                    | B14                                                                                                |
| FR15 | Driver Request Management               | B16, B26 (request expiry)                                                                          |
| FR16 | Ride Lifecycle                          | B18, B19, B26 (expiry, auto-end, reminders)                                                        |
| FR17 | Payment & Commission                    | B19, B20, B23, B26 (auto-paid cash)                                                                |
| FR18 | Driver Cancellation                     | B17, B23 (reversal), B26 (flag job)                                                                |
| FR19 | Driver Rating                           | B20                                                                                                |
| FR20 | Ride & Booking State Machine            | B15–B19, B24 (F5), B26                                                                             |
| FR21 | Cost Calculation                        | B15 (fare range), B19 (final fare, GPS fallback)                                                   |
| FR22 | No-Show Handling                        | B19, B22, B23                                                                                      |
| FR23 | Chat                                    | B21, B26 (purge)                                                                                   |
| FR24 | Edit Ride                               | B14                                                                                                |
| FR25 | Account Management                      | B7                                                                                                 |
| FR26 | Safety Features                         | B15 (trip details for sharing), B22 (SOS)                                                          |

### Non-functional requirements

| ID    | Name            | Phases                                                                                                                                    |
| ----- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| NFR01 | Availability    | B2 (health endpoint for the monitor), B10 (maintenance broadcast). Uptime monitoring, restarts and backups: the deployment roadmap (F17). |
| NFR02 | Performance     | B6 (push within 5 s), B18 (GPS every 5 s), B28 (k6, 100 users, p95 < 3 s)                                                                 |
| NFR03 | Security        | B3, B4, B5, B7 (private files), B12, B27; HTTPS in the deployment roadmap                                                                 |
| NFR04 | Usability       | B2 (stable error codes for translation), B6 (Arabic and English push); the UI is frontend work                                            |
| NFR05 | Maintainability | B2 (layers, /api/v1, ESLint), every phase (tests), B28 (coverage ≥ 60%)                                                                   |
| NFR06 | Scalability     | B28 (document-scale data plus 100 concurrent users)                                                                                       |
| NFR07 | Data Integrity  | DB, B15, B16 (concurrency tests), B11, B12, B17                                                                                           |

### Use cases

| UC    | Name                     | Phases                                                           |
| ----- | ------------------------ | ---------------------------------------------------------------- |
| UC-01 | Register                 | B4, B5, B27                                                      |
| UC-02 | Login                    | B5                                                               |
| UC-03 | Book Ride                | B15, B16                                                         |
| UC-04 | Cancel Booking           | B15, B17                                                         |
| UC-05 | Pay For Ride             | B19, B20                                                         |
| UC-06 | Calculate Cost Share     | B19                                                              |
| UC-07 | Manage Profile           | B7                                                               |
| UC-08 | Submit Support Requests  | B22                                                              |
| UC-09 | Submit Rating            | B20                                                              |
| UC-10 | View Ride History        | B14, B15, B20                                                    |
| UC-11 | Get Notified             | B6, B10 (broadcast), B25 (admin badges), B26 (job notifications) |
| UC-12 | Offer Ride               | B14                                                              |
| UC-13 | Set Intermediate Stops   | B13, B14                                                         |
| UC-14 | Manage Ride Requests     | B16                                                              |
| UC-15 | Apply to Become a Driver | B8                                                               |
| UC-16 | Manage Users             | B24                                                              |
| UC-17 | Manage Payments          | B12                                                              |
| UC-18 | Verify Documents         | B9, B26                                                          |
| UC-19 | Generate Reports         | B25                                                              |
| UC-20 | Handle Support Requests  | B23                                                              |
| UC-21 | Request Withdrawal       | B11, B12                                                         |
| UC-22 | Edit Ride                | B14                                                              |
| UC-23 | Delete Account           | B7                                                               |
| UC-24 | Cancel Ride (Driver)     | B17                                                              |
| UC-25 | Trigger SOS              | B22                                                              |
| UC-26 | Manage Trip Progress     | B18, B19                                                         |
