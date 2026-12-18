# EcoRide database development roadmap (12-table design)

**Status: all 14 phases are done and verified (2026-11-29). Part B lists every owner decision, including the ones made after approval (O9 to O13).**

- Sources of truth, in order:
  1. `code/DataBase/Schema diagram.md` (the 12-table design; called `Schema diagram.txt` in the phase text below, renamed later)
  2. the owner's decisions in Part B
  3. `documentation/EcoRide x4.docx` (it replaced `EcoRide_x3.docx`), called "the doc" below (FR, NFR and UC numbers refer to it)
- Stack (from the doc, do not change): MySQL 8.0.46 for development, tested on 8.4 before deployment; Node.js + Express; Turf.js; Jest.
- Written for: AI coding agents and the project team. Every phase says exactly what to build, so no design choices are left to the agent. If something isn't covered, stop and ask the owner.

---

## Part A. Review summary

1. **The doc no longer has the old ERD.** Section 4.5.2 is an empty heading, so the class diagram (Fig. 22) is the only design figure left. The owner asked to rename 4.5 to "Class Diagram and Database Schema" and 4.5.2 to "Database Schema Diagram", with the schema diagram as its figure.
2. **The class diagram and the schema diagram now agree** on the main structure: User, DriverProfile, Ride, Booking, Message, Transaction, SupportTicket, Admin, AuditLog, DriverDocument. The class diagram still shows a few fields the schema computes instead of storing: `ratingAvg/ratingCount`, `fareMin/fareMax`, `expiresAt`, `flaggedForReview` (now a `system_review` ticket), and `shareTrip` (app-only). That's acceptable for a class diagram, but the owner may want to mark them as derived.
3. **The live `ecoride` database still has the old 13-table structure.** `schema.sql`, `seed.sql` and `ERD.txt` were removed from `code/DataBase/`. Phase 2 writes a new `schema.sql` and rebuilds `ecoride`, which drops it, so the owner is asked first.
4. **Doc text to update** (the owner's job, listed in Phase 14's sync list):
   - **FR05 emission ratios.** FR05 says EF_hybrid = 0.80 × EF_petrol and EF_electric = 0.27 × EF_petrol. The new values (0.110 and 0.080 against 0.170) are 0.65 × and 0.47 ×.
   - **Fixed amounts are now settings.** FR03/FR17 state the 0.10 JOD commission and FR13 the 5 JOD driver minimum as fixed amounts; both are now admin-editable settings. The 1 JOD deposit stays fixed, as the doc says.
   - **UC-11 wording.** Admin alerts go to the dashboard, not mobile push.
   - **CLAUDE.md** describes the deleted files and is updated in Phase 1.

## Part B. Owner decisions (all made)

| ID | Decision |
|---|---|
| D1 | `Schema diagram.txt` is the source of truth. |
| D4 | **Settings, 8 keys, all admin-editable:** `rate_per_km_electric` 0.040, `rate_per_km_hybrid` 0.050, `ef_petrol` 0.170, `ef_hybrid` 0.110, `ef_electric` 0.080, `commission_per_ride` 0.10, `driver_min_balance` 5.00, `match_radius_km` 1. These are starting estimates (seed data). |
| D5 | Phones are stored as E.164 Jordanian mobile numbers, `+9627XXXXXXXX`, validated and normalized on input. |
| D6 | Every DATETIME is UTC. The apps convert to Asia/Amman. |
| D7 | During development, rebuild from `schema.sql` + `seed.sql`. Switch to migrations after the first deployment. |
| D8 | Develop on MySQL 8.0.46, avoid features removed in 8.4, use `caching_sha2_password`, and do one test run on 8.4 before deployment. |
| D11 | During a cash dispute the 1 JOD stays held until Support resolves the ticket. |
| D12 | Libraries: express, mysql2, socket.io, jsonwebtoken, bcrypt, node-cron, @turf/turf, zod, multer, dotenv. Dev: jest, supertest (O8). |
| D13 | The old review file is deleted (done). |
| Columns | All the columns from the review are added. The "who did it" columns are restored (`reviewed_by`, `processed_by`, `resolved_by`). Admins have no `device_token`; their alerts are dashboard-only (Socket.io + unread badge). |
| Deletion | `status='deleted'`, with `full_name`, `phone` and `photo_path` set to NULL. The phone becomes free again, the row stays, and `token_version` goes up by 1. |
| Vehicle change | New details go in `driver_profile.pending_vehicle` (JSON) and the documents as `pending`. Approval copies them into the vehicle columns and clears the JSON; rejection clears it. Plate uniqueness is checked at approval. |
| Tokens | `token_version INT NOT NULL DEFAULT 0` on `user` and `admin`, carried in the JWT. It goes up on logout from all devices, ban, suspension, password reset, phone change, account deletion and admin deactivation. |
| Definitions | Reuse the previous schema's definitions for every column that still exists. |
| O1 | **The deposit is fixed:** backend constant `DEPOSIT_JOD = 1.00`, not a setting, and no column. |
| O2 | **Active Users** follows the doc's FR05/UC-19 definition: completed at least one ride, as driver or passenger, in the last 12 months. No `last_login_at`. |
| O3 | **OTP:** a used code is expired (`expires_at = now`), not deleted. A nightly job deletes rows older than 24 h. |
| O4 | **Uniqueness helpers:** STORED generated columns `booking.live_ride_passenger` (unique with `passenger_id`) and `wallet_transaction.commission_ride_id` (unique). They live in `schema.sql` only, not the diagram. |
| O5 | **GPS fallback:** if `km_at_pickup` or `km_at_dropoff` is missing, the passenger's segment uses `booking.planned_km` (still capped at the maximum fare). If `ride.actual_km` is missing, the route length is used. The fallback is noted for Support (see Phase 11). |
| O6 | **Folders:** `code/backend/src/{routes,controllers,services,db,jobs,sockets}`, with tests in `code/backend/tests/`. `db/` holds the pool, transactions and repositories (the doc's NFR05 data-access layer). |
| O7 | **First application** writes the vehicle columns directly with `driver_status='pending'`. `pending_vehicle` is used only for later changes. |
| O8 | **Tests:** dev dependencies `jest` and `supertest`. Business rules need ≥ 60% line coverage (NFR05). |
| O9 | **`ride.cancelled_by` has a third value, `'system'`** (approved after Phase 12): `ENUM('driver','support','system')`. Cancellations caused by a driver's suspension or ban use `cancelled_by='system'` and `cancel_reason='driver_suspended'`, so reports and the audit trail do not show Support or the driver doing something they did not do. The diagram is unchanged: it shows column types, not ENUM values. |
| O10 | **FR01 departure-date rule:** a ride may not depart after the driver's `reverification_date`. The comparison is on the Jordan calendar date of the departure, and the date itself is allowed. `rideRepo.create` and `rideRepo.updateBeforeAcceptance` (whenever `departure_at` changes) refuse it with `RideError` code `RIDE_AFTER_REVERIFICATION`. The seed drivers re-verify on 2033-12-31 (their licence documents agree with that). |
| O11 | **Suspended or banned driver (FR01 exception 2, FR02):** a ride in progress may finish. Every ride that has not started is cancelled by the system (`driver_suspended`); each accepted passenger gets the 1.00 deposit back in full and pending requests are cancelled and released. No compensation is paid and none of it counts as a late cancellation (FR18). The passengers are to be notified (the services return the notifications; sending them is API work). Implemented in `services/suspension.js`, used by the daily `reverificationSweep`. |
| O12 | **Unpaid wallet bookings are collected when possible:** approving a top-up (`services/topups.js`) pays the passenger's unpaid wallet bookings oldest first and stops at the first one the balance cannot cover; `defaultUnpaid` tries to collect a wallet booking once before it defaults it. A cash booking whose passenger confirmed is left to `autoPaidCash`, and only an open flag ticket with no ride suppresses `flagLateCancellers`. |
| O13 | **An expired ride counts as a late cancellation (FR16 exception 1, FR18):** a ride that expires with accepted passengers counts once towards the 3-in-30-days flag, however many passengers it had; a ride with no accepted passengers expires without penalty. `lateCancellationsByDriver` returns `expiredRideIds` for them. |
| O14 | **CliQ reference reuse (F7, approved 2026-12-01, applied in backend phase B1):** generated helper `wallet_transaction.live_cliq_reference = IF(status <> 'rejected', cliq_reference, NULL)` with `UNIQUE uq_wt_live_cliq_reference` replaces `uq_wt_cliq_reference`, so a rejected top-up's reference can be submitted again. `schema.sql` only; the diagram is unchanged. |

---

## Part C. Rules every phase follows

1. **Secrets.** Read credentials only from the project-root `.env`, loaded with `dotenv` (path `../../.env` from `code/backend`). Never print or log them. Pass the password to the `mysql` CLI only through the `MYSQL_PWD` environment variable.
2. **Databases.** Automated tests run only against `ecoride_test`. Rebuilding `ecoride` drops it, so **ask the owner in chat every time**.
3. **Phase gate.** Finish one phase, run its tests, and report the steps done, the tests run, and their results. Then stop and ask for approval. A failing test is fixed before reporting. Never report something as working without running it.
4. **Names.** Use column and enum names exactly as in Phase 2, with the prefixes `chk_`, `uq_`, `fk_`, `idx_`, `sp_` and `trg_`.
5. **Money.** Money columns are `DECIMAL`, and `mysql2` returns them as strings. All JS money calculations use integer cents through `db/money.js`. No floats.
6. **Geography.** All geometry is SRID 4326. SQL that writes or reads geometry uses `'axis-order=long-lat'`, so JS always works in `[lng, lat]` like OSRM, GeoJSON and Turf. Write: `ST_GeomFromText(?, 4326, 'axis-order=long-lat')`. Read: `ST_Longitude(p)`, `ST_Latitude(p)`, or `ST_AsText(p, 'axis-order=long-lat')`. `ride.stops` JSON stores `lng` and `lat` as numbers.
7. **Time.**
   - Every DATETIME is UTC. Each connection runs `SET time_zone = '+00:00'`, and so do the first lines of `schema.sql` and `seed.sql`.
   - Code never calls `NOW()`. Functions take a `now` (JS `Date`) parameter so tests can control time.
   - Column defaults (`DEFAULT CURRENT_TIMESTAMP`) are allowed, because the session runs in UTC.
8. **Data access.** Repository functions take the connection first: `fn(conn, …)`. Multi-step writes run in `withTransaction`. Rules that protect money or seats are written as conditional `UPDATE … WHERE <rule>`, and `affectedRows === 0` means the rule failed (NFR07).
9. **Settings.** The 8 setting values (rates, emission factors, commission, driver minimum balance, match radius) are read from the `setting` table at the moment they're used. Every other fixed number from the doc, including `DEPOSIT_JOD = '1.00'`, lives in `src/config/rules.js`.
10. **Scope.** Don't add tables, columns, or libraries that this file doesn't list.

---

## Part D. Phases

### Phase 1: Environment and baseline

**Objective.** A safe, repeatable setup: an app user without DDL rights, a test database, one-command rebuilds, a consistency checker, and up-to-date agent instructions.

**To-do**
1. Add these keys to the root `.env` without printing it: `DB_APP_USER=ecoride_app`, `DB_APP_PASSWORD=<random 24 chars generated by the agent>`, `DB_TEST_NAME=ecoride_test`, `MYSQL_BIN=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe`. Keep the existing root keys, which only the admin scripts use. Remove the UTF-8 BOM if there is one.
2. Create `code/backend/package.json` (`"private": true`, CommonJS). Install `mysql2` and `dotenv`, and dev `jest` and `supertest`. The other approved libraries are installed in the phase that first uses them; express, socket.io, jsonwebtoken, zod and multer belong to the API work after this roadmap. Add scripts: `"db:reset": "node scripts/reset-db.js"`, `"db:checks": "node scripts/run-checks.js"`, `"test": "jest --runInBand"`, `"test:coverage": "jest --runInBand --coverage"`.
3. Create a root `.gitignore` with `.env`, `node_modules/`, and `~$*.docx`.
4. `code/backend/scripts/create-app-user.js` (connects as root):
   - `CREATE DATABASE IF NOT EXISTS ecoride_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`
   - `CREATE USER IF NOT EXISTS ?@'localhost' IDENTIFIED WITH caching_sha2_password BY ?`
   - `GRANT SELECT, INSERT, UPDATE, DELETE ON ecoride.*` and the same `ON ecoride_test.*`

   Run it once.
5. `code/backend/scripts/reset-db.js <ecoride|ecoride_test> [--seed] [--confirm-drop]`:
   - Read `code/DataBase/schema.sql` (and `seed.sql` with `--seed`).
   - Replace the database name in exactly these statements: `DROP DATABASE IF EXISTS ecoride;`, `CREATE DATABASE ecoride `, and `USE ecoride;`.
   - Pipe the result to `MYSQL_BIN` as root, with `MYSQL_PWD` in the child environment. The CLI handles the `DELIMITER` blocks used by the triggers.
   - Refuse `ecoride` without `--confirm-drop`, which the agent uses only after the owner says yes.
   - Exit with a non-zero code on any CLI error.
6. `code/backend/scripts/run-checks.js [db]`: runs every query in `code/DataBase/checks.sql` as the app user, prints `PASS <name>` or `FAIL <name> (<n> rows)` with the rows, and exits 1 on any failure. Each query in `checks.sql` begins with `-- check: <name>` and returns rows only when something is wrong. `checks.sql` itself is written in Phase 2.
7. `code/backend/jest.config.js`: `testEnvironment: 'node'`, `globalSetup: './tests/global-setup.js'`, `collectCoverageFrom: ['src/services/**/*.js', 'src/db/**/*.js', 'src/jobs/**/*.js']`. The 60% line threshold (`coverageThreshold.global.lines = 60`) is added in Phase 14, when all the business-rule code exists. Global setup runs `reset-db.js ecoride_test --seed` once Phase 4 exists; until then it runs without `--seed`.
8. `code/backend/tests/helpers/db.js`: exports an app-user pool to `ecoride_test`.
9. **Update `CLAUDE.md`** to describe the real project state:
   - the 12-table design in `Schema diagram.txt`, and the files the roadmap will create
   - `ecoride_test` and the app user
   - the rebuild-only-with-approval rule
   - the npm scripts
   - a link to this roadmap and the Part C rules

   Remove the references to deleted files and the old tables.

**Expected outcome.** The app user and `ecoride_test` exist, the scripts work, Jest runs, and `CLAUDE.md` is current.

**Testing** (`tests/phase1.env.test.js`, plus commands)
- The app user can SELECT/INSERT/UPDATE/DELETE in `ecoride_test`. `CREATE TABLE t(i INT)` fails with error 1142. The user's plugin is `caching_sha2_password` (`SELECT plugin FROM mysql.user`, run as root in a script).
- `reset-db.js ecoride` without `--confirm-drop` exits non-zero, and `ecoride`'s table list is unchanged.
- `npm test` runs. Report the result in this phase as "0 suites besides phase1".

---

### Phase 2: Schema (`schema.sql`) from the diagram

**Objective.** A `schema.sql` that builds exactly the 12 tables in `Schema diagram.txt`, with keys, NULL rules, enums, CHECKs and indexes.

**To-do**
1. Write `code/DataBase/schema.sql`:
   - Header comment
   - `DROP DATABASE IF EXISTS ecoride;`
   - `CREATE DATABASE ecoride CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;`
   - `USE ecoride;`
   - `SET time_zone = '+00:00';`
   - All tables `ENGINE=InnoDB`, in this order: admin, user, otp_code, driver_profile, driver_document, ride, booking, message, wallet_transaction, support_ticket, audit_log, setting.

   Column definitions, exactly:

**admin**
- `id INT AUTO_INCREMENT PK`
- `full_name VARCHAR(100) NOT NULL`
- `username VARCHAR(50) NOT NULL` with `uq_admin_username`
- `password_hash CHAR(60) NOT NULL`
- `role ENUM('super_admin','support','finance','verification') NOT NULL`
- `is_active BOOLEAN NOT NULL DEFAULT TRUE`
- `token_version INT NOT NULL DEFAULT 0`

**user**
- `id INT AUTO_INCREMENT PK`
- `full_name VARCHAR(100) NULL`
- `phone VARCHAR(20) NULL` with `uq_user_phone`
- `password_hash CHAR(60) NOT NULL`
- `photo_path VARCHAR(255) NULL`
- `status ENUM('inactive','active','suspended','banned','deleted') NOT NULL DEFAULT 'inactive'`
- `last_mode ENUM('passenger','driver') NOT NULL DEFAULT 'passenger'`
- `wallet_balance DECIMAL(10,2) NOT NULL DEFAULT 0` (may be negative)
- `held_balance DECIMAL(10,2) NOT NULL DEFAULT 0`
- `failed_logins TINYINT UNSIGNED NOT NULL DEFAULT 0`
- `token_version INT NOT NULL DEFAULT 0`
- `device_token VARCHAR(255) NULL`
- `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`

CHECKs:
- `chk_user_held (held_balance >= 0)`
- `chk_user_identity (status = 'deleted' OR (full_name IS NOT NULL AND phone IS NOT NULL))`
- `chk_user_deleted (status <> 'deleted' OR (full_name IS NULL AND phone IS NULL AND photo_path IS NULL))`
- `chk_user_phone (phone IS NULL OR REGEXP_LIKE(phone, '^\\+9627[789][0-9]{7}$'))`

**otp_code** (no FK, used before a user exists)
- `id INT AUTO_INCREMENT PK`
- `phone VARCHAR(20) NOT NULL`
- `purpose ENUM('register','password_reset','phone_change','account_deletion','login_unlock') NOT NULL`
- `code_hash CHAR(60) NOT NULL`
- `attempts TINYINT UNSIGNED NOT NULL DEFAULT 0`
- `expires_at DATETIME NOT NULL`
- `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `idx_otp_phone (phone, created_at)`
- `chk_otp_attempts (attempts <= 5)`, `chk_otp_expiry (expires_at >= created_at)`

**driver_profile**
- `user_id INT PK`, with `fk_driver_user → user(id)`
- `driver_status ENUM('pending','approved','rejected','suspended') NOT NULL DEFAULT 'pending'`
- `plate_number VARCHAR(15) NOT NULL` with `uq_driver_plate`
- `vehicle_model VARCHAR(60) NOT NULL`
- `vehicle_color VARCHAR(30) NOT NULL`
- `vehicle_type ENUM('electric','hybrid') NOT NULL`
- `seat_capacity TINYINT UNSIGNED NOT NULL`
- `reverification_date DATE NULL`
- `pending_vehicle JSON NULL`

CHECKs:
- `chk_driver_seats (seat_capacity >= 2)`
- `chk_driver_reverification (driver_status <> 'approved' OR reverification_date IS NOT NULL)`
- `chk_driver_pending_vehicle (pending_vehicle IS NULL OR JSON_SCHEMA_VALID('{"type":"object","required":["plate_number","vehicle_model","vehicle_color","vehicle_type","seat_capacity"],"properties":{"plate_number":{"type":"string","maxLength":15},"vehicle_model":{"type":"string","maxLength":60},"vehicle_color":{"type":"string","maxLength":30},"vehicle_type":{"enum":["electric","hybrid"]},"seat_capacity":{"type":"integer","minimum":2}},"additionalProperties":false}', pending_vehicle))`

**driver_document**
- `id INT AUTO_INCREMENT PK`
- `driver_id INT NOT NULL`, with `fk_doc_driver → driver_profile(user_id)`
- `type ENUM('driving_licence','vehicle_licence','insurance') NOT NULL`
- `file_path VARCHAR(255) NOT NULL` (private storage)
- `expiry_date DATE NULL`
- `status ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending'`
- `reviewed_by INT NULL`, with `fk_doc_reviewer → admin(id)`
- `reject_reason VARCHAR(255) NULL`
- `submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `idx_doc_driver (driver_id)`, `idx_doc_queue (status, submitted_at)`

CHECKs:
- `chk_doc_expiry ((type = 'insurance') = (expiry_date IS NULL))`
- `chk_doc_reviewed (status = 'pending' OR reviewed_by IS NOT NULL)`
- `chk_doc_reject (status <> 'rejected' OR reject_reason IS NOT NULL)`

**ride**
- `id INT AUTO_INCREMENT PK`
- `driver_id INT NOT NULL`, with `fk_ride_driver → driver_profile(user_id)`
- `start_address VARCHAR(255) NOT NULL`, `start_point POINT NOT NULL SRID 4326`
- `end_address VARCHAR(255) NOT NULL`, `end_point POINT NOT NULL SRID 4326`
- `route LINESTRING NOT NULL SRID 4326` (OSRM geometry, passes through the stops)
- `stops JSON NULL`
- `departure_at DATETIME NOT NULL`
- `est_duration_min SMALLINT UNSIGNED NOT NULL`
- `rate_per_km DECIMAL(6,3) NOT NULL` (copy of the setting at creation)
- `vehicle_type ENUM('electric','hybrid') NOT NULL` (copy of `driver_profile.vehicle_type` at creation)
- `seats_total TINYINT UNSIGNED NOT NULL`, `seats_available TINYINT UNSIGNED NOT NULL`
- `actual_km DECIMAL(6,2) NULL`
- `status ENUM('available','full','in_progress','completed','cancelled','expired') NOT NULL DEFAULT 'available'`
- `started_at DATETIME NULL`, `ended_at DATETIME NULL`
- `ended_by ENUM('driver','system') NULL`
- `cancelled_by ENUM('driver','support','system') NULL` (the third value is decision O9)
- `cancel_reason VARCHAR(100) NULL`
- `cancelled_at DATETIME NULL`

Indexes: `idx_ride_driver (driver_id, status)`, `idx_ride_search (status, departure_at)`, `SPATIAL sp_ride_route (route)`, `SPATIAL sp_ride_start (start_point)`, `SPATIAL sp_ride_end (end_point)`.

CHECKs:
- `chk_ride_seats_total (seats_total >= 1)`
- `chk_ride_seats_avail (seats_available BETWEEN 0 AND seats_total)`
- `chk_ride_positive (rate_per_km > 0 AND est_duration_min > 0)`
- `chk_ride_cancel ((status = 'cancelled') = (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL))`
- `chk_ride_end ((ended_at IS NULL) = (ended_by IS NULL) AND (ended_at IS NULL OR (started_at IS NOT NULL AND ended_at >= started_at)))`
- `chk_ride_completed (status <> 'completed' OR (ended_at IS NOT NULL AND actual_km IS NOT NULL))`
- `chk_ride_stops (stops IS NULL OR JSON_SCHEMA_VALID('{"type":"array","items":{"type":"object","required":["seq","address","lng","lat"],"properties":{"seq":{"type":"integer","minimum":1},"address":{"type":"string","maxLength":255},"lng":{"type":"number"},"lat":{"type":"number"}},"additionalProperties":false}}', stops))`

**booking**
- `id INT AUTO_INCREMENT PK`
- `ride_id INT NOT NULL`, with `fk_booking_ride → ride(id)`
- `passenger_id INT NOT NULL`, with `fk_booking_passenger → user(id)`
- `pickup_address VARCHAR(255) NOT NULL`, `pickup_point POINT NOT NULL SRID 4326`
- `dropoff_address VARCHAR(255) NOT NULL`, `dropoff_point POINT NOT NULL SRID 4326`
- `planned_km DECIMAL(6,2) NOT NULL`
- `payment_method ENUM('wallet','cash') NOT NULL`
- `status ENUM('pending','accepted','rejected','expired','cancelled','on_board','no_show','completed') NOT NULL DEFAULT 'pending'`
- `cancelled_by ENUM('passenger','driver','support','system') NULL`
- `reason_code VARCHAR(100) NULL`
- `requested_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `accepted_at DATETIME NULL`, `cancelled_at DATETIME NULL`, `arrived_at DATETIME NULL`
- `arrived_point POINT NULL SRID 4326`
- `km_at_pickup DECIMAL(6,2) NULL`, `km_at_dropoff DECIMAL(6,2) NULL`
- `completed_at DATETIME NULL`
- `fare DECIMAL(6,2) NULL`
- `payment_status ENUM('unpaid','paid','disputed','defaulted') NULL`
- `passenger_cash_confirmed_at DATETIME NULL`, `driver_cash_confirmed_at DATETIME NULL`
- `rating_for_driver TINYINT UNSIGNED NULL`, `review_for_driver VARCHAR(500) NULL`
- `rating_for_passenger TINYINT UNSIGNED NULL`, `review_for_passenger VARCHAR(500) NULL`
- *(O4 helper, schema.sql only)* `live_ride_passenger INT GENERATED ALWAYS AS (IF(status IN ('pending','accepted','on_board'), ride_id, NULL)) STORED` with `uq_booking_live (live_ride_passenger, passenger_id)`
- Indexes: `idx_booking_ride (ride_id, status)`, `idx_booking_passenger (passenger_id, status)`

CHECKs:
- `chk_booking_rating_driver (rating_for_driver IS NULL OR rating_for_driver BETWEEN 1 AND 5)`
- `chk_booking_rating_passenger (rating_for_passenger IS NULL OR rating_for_passenger BETWEEN 1 AND 5)`
- `chk_booking_rating_state ((rating_for_driver IS NULL AND rating_for_passenger IS NULL) OR status = 'completed')`
- `chk_booking_km (planned_km > 0 AND (km_at_pickup IS NULL OR km_at_dropoff IS NULL OR km_at_dropoff >= km_at_pickup))`
- `chk_booking_fare (fare IS NULL OR fare >= 0)`
- `chk_booking_payment ((status = 'completed') = (payment_status IS NOT NULL))`
- `chk_booking_completed (status <> 'completed' OR (completed_at IS NOT NULL AND fare IS NOT NULL))`
- `chk_booking_accepted (status NOT IN ('accepted','on_board','no_show','completed') OR accepted_at IS NOT NULL)`
- `chk_booking_cancel ((status = 'cancelled') = (cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL))`
- `chk_booking_cash (payment_method = 'cash' OR (passenger_cash_confirmed_at IS NULL AND driver_cash_confirmed_at IS NULL))`

**message**
- `id INT AUTO_INCREMENT PK`
- `booking_id INT NOT NULL`, with `fk_message_booking → booking(id)`
- `sender_id INT NOT NULL`, with `fk_message_sender → user(id)`
- `body VARCHAR(1000) NOT NULL`
- `sent_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- `idx_message_booking (booking_id, sent_at)`, `idx_message_sent (sent_at)`
- `chk_message_body (CHAR_LENGTH(body) BETWEEN 1 AND 1000)`

**wallet_transaction**
- `id INT AUTO_INCREMENT PK`
- `user_id INT NOT NULL`, with `fk_wt_user → user(id)`
- `ride_id INT NULL`, with `fk_wt_ride → ride(id)`
- `booking_id INT NULL`, with `fk_wt_booking → booking(id)`
- `type ENUM('topup','withdrawal','fare','deposit_forfeit','compensation','commission','debt_recovery','reversal') NOT NULL`
- `amount DECIMAL(10,2) NOT NULL` (signed: + credit, − debit)
- `status ENUM('pending','completed','rejected') NOT NULL`
- `cliq_reference VARCHAR(50) NULL` with `uq_wt_cliq_reference`
- `cliq_transfer_at DATETIME NULL`
- `proof_path VARCHAR(255) NULL`
- `payout_name VARCHAR(150) NULL`, `payout_alias VARCHAR(50) NULL`
- `reverses_id INT NULL` with `uq_wt_reverses`, and `fk_wt_reverses → wallet_transaction(id)`
- `processed_by INT NULL`, with `fk_wt_processor → admin(id)`
- `note VARCHAR(255) NULL`
- `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- *(O4 helper, schema.sql only)* `commission_ride_id INT GENERATED ALWAYS AS (IF(type = 'commission', ride_id, NULL)) STORED` with `uq_wt_commission_ride (commission_ride_id)`
- Indexes: `idx_wt_user (user_id, created_at)`, `idx_wt_booking (booking_id)`, `idx_wt_ride (ride_id)`, `idx_wt_queue (status, type, created_at)`

CHECKs:
- `chk_wt_nonzero (amount <> 0)`
- `chk_wt_topup (type <> 'topup' OR (amount > 0 AND cliq_reference IS NOT NULL AND cliq_transfer_at IS NOT NULL AND proof_path IS NOT NULL))`
- `chk_wt_withdrawal (type <> 'withdrawal' OR (amount < 0 AND payout_name IS NOT NULL AND payout_alias IS NOT NULL))`
- `chk_wt_commission (type <> 'commission' OR (amount < 0 AND ride_id IS NOT NULL))`
- `chk_wt_reversal ((type = 'reversal') = (reverses_id IS NOT NULL))`
- `chk_wt_pending (status <> 'pending' OR type IN ('topup','withdrawal'))`
- `chk_wt_processed (type NOT IN ('topup','withdrawal') OR status = 'pending' OR processed_by IS NOT NULL)`
- `chk_wt_rejected (status <> 'rejected' OR note IS NOT NULL)`

**support_ticket**
- `id INT AUTO_INCREMENT PK` (also the reference number)
- `user_id INT NOT NULL`, with `fk_ticket_user → user(id)`
- `ride_id INT NULL`, with `fk_ticket_ride → ride(id)`
- `booking_id INT NULL`, with `fk_ticket_booking → booking(id)`
- `category ENUM('ride_dispute','payment_issue','cash_dispute','no_show_dispute','account_problem','sos','system_review') NOT NULL`
- `priority ENUM('normal','high') NOT NULL DEFAULT 'normal'`
- `description TEXT NOT NULL`
- `evidence_path VARCHAR(255) NULL`
- `location POINT NULL SRID 4326`
- `status ENUM('open','on_hold','escalated','resolved','merged') NOT NULL DEFAULT 'open'`
- `merged_into_id INT NULL`, with `fk_ticket_merged → support_ticket(id)`
- `resolved_by INT NULL`, with `fk_ticket_resolver → admin(id)`
- `resolution VARCHAR(1000) NULL`
- `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- Indexes: `idx_ticket_user (user_id)`, `idx_ticket_queue (status, priority, created_at)`

CHECKs:
- `chk_ticket_merged ((status = 'merged') = (merged_into_id IS NOT NULL))`
- `chk_ticket_location (location IS NULL OR category = 'sos')`
- `chk_ticket_sos (category <> 'sos' OR priority = 'high')`
- `chk_ticket_resolved (status <> 'resolved' OR (resolved_by IS NOT NULL AND resolution IS NOT NULL))`

**audit_log**
- `id BIGINT AUTO_INCREMENT PK`
- `admin_id INT NOT NULL`, with `fk_audit_admin → admin(id)`
- `action VARCHAR(50) NOT NULL`
- `target_type VARCHAR(30) NOT NULL`
- `target_id INT NULL`
- `reason VARCHAR(500) NULL`
- `created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP`
- Indexes: `idx_audit_admin (admin_id, created_at)`, `idx_audit_target (target_type, target_id)`

**setting**
- `setting_key VARCHAR(50) PK`
- `setting_value VARCHAR(100) NOT NULL`
- `chk_setting_key (setting_key IN ('rate_per_km_electric','rate_per_km_hybrid','ef_petrol','ef_hybrid','ef_electric','commission_per_ride','driver_min_balance','match_radius_km'))`
- `chk_setting_number (REGEXP_LIKE(setting_value, '^[0-9]+(\\.[0-9]+)?$'))`

2. At the end of `schema.sql`, insert the 8 setting rows in key order: `0.040`, `0.050`, `0.170`, `0.110`, `0.080`, `0.10`, `5.00`, `1`. Add a comment that these are starting estimates the admin can change, and that the 1 JOD deposit is fixed in the backend (`DEPOSIT_JOD`).
3. Write `code/DataBase/checks.sql`. Each query returns rows only when something is wrong:
   - `ledger_matches_balance`: `user.wallet_balance` ≠ the sum of that user's `completed` transactions
   - `holds_match`: `user.held_balance` ≠ 1.00 × the number of bookings with `status IN ('pending','accepted','on_board')` or (`status='completed'` and `payment_status IN ('unpaid','disputed')`), plus the sum of |amount| of the user's pending withdrawals.
   - `seats_match`: rides not `cancelled`/`expired` where `seats_available` ≠ `seats_total` − count of bookings in (`accepted`,`on_board`,`completed`,`no_show`)
   - `ride_status_matches_seats`: `full` with seats > 0, or `available` with seats = 0
   - `commission_charged`: completed rides with ≥ 1 completed booking and no commission row
   - `pending_vehicle_plate_free`: a `pending_vehicle.plate_number` equal to another driver's `plate_number`
4. Don't change `Schema diagram.txt`. The two O4 helper columns exist only in `schema.sql`.
5. Rebuild `ecoride_test`. Then **ask the owner** before `reset-db.js ecoride --confirm-drop`, which replaces the old 13-table database.

**Expected outcome.** Both databases have the 12-table design. `checks.sql` exists.

**Testing** (`tests/phase2.schema.test.js`)
- `information_schema` comparison: the table list equals the 12 names, and each table's column names, in order, equal the diagram plus the two O4 helper columns (`booking.live_ride_passenger`, `wallet_transaction.commission_ride_id`).
- Every enum's values match this file (read `COLUMN_TYPE`).
- For **every CHECK and UNIQUE** above, one test writes a breaking row inside a rolled-back transaction and expects error 3819 or 1062. Another writes a valid row and expects success. This covers the JSON schema checks with a missing key or a wrong type, and the phone regex with `0791234567` (rejected) and `+962791234567` (accepted).
- `EXPLAIN` of `MBRIntersects(route, <box>)` lists `sp_ride_route` as a possible key.
- `run-checks.js ecoride_test` passes on the empty schema.

---

### Phase 3: Integrity triggers

**Objective.** The audit log is append-only (FR05). The wallet ledger can't be edited, only reversed (FR03, NFR07). A ticket can't be merged into itself.

**To-do.** Append to `schema.sql` with `DELIMITER $$` blocks:
1. `trg_audit_no_update` and `trg_audit_no_delete`: `SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'audit_log is append-only'`.
2. `trg_wt_no_delete`: `SIGNAL … 'wallet_transaction is append-only'`.
3. `trg_wt_guard_update` signals if any of `user_id`, `ride_id`, `booking_id`, `type`, `amount`, `reverses_id`, `created_at` changes (`NOT (OLD.x <=> NEW.x)`), or if `OLD.status <> 'pending'`. It allows only pending → completed/rejected, together with `processed_by` and `note`.
4. `trg_ticket_no_self_merge` (BEFORE UPDATE): signals if `NEW.merged_into_id = NEW.id`.
5. Rebuild `ecoride_test`, then ask the owner before rebuilding `ecoride`.

**Expected outcome.** No one, root included, can change history.

**Testing** (`tests/phase3.triggers.test.js`)
- An UPDATE or DELETE on `audit_log` fails with 1644, also as root.
- A DELETE on `wallet_transaction` fails with 1644. Changing the amount of a pending top-up fails with 1644.
- Pending → completed succeeds. Completed → rejected fails with 1644.
- A self-merge fails with 1644.
- `SHOW TRIGGERS` lists exactly 5.

---

### Phase 4: Seed data

**Objective.** Test data that follows every documented rule and covers every state.

**To-do.** Write `code/DataBase/seed.sql`, starting with `USE ecoride;` and `SET time_zone = '+00:00';`. All accounts use password `Test@1234`; generate one bcrypt hash and reuse it through `SET @pw`.

1. **Admins:** `super`, `support`, `finance`, `verification` (one per role, usernames as written), plus one inactive support admin.
2. **Users** (phones `+962791000001…`):
   - 1 Layla, approved driver, electric
   - 2 Omar, approved driver, hybrid, with a `pending_vehicle` change and its 2 pending documents
   - 3 Sara, passenger
   - 4 Khaled, passenger
   - 5 Nour, pending driver (first application)
   - 6 Rami, suspended driver
   - 7 Dana, banned
   - 8, deleted (name, phone and photo NULL, zero balances)
   - 9 Lina, inactive (registered, not verified)
3. **Driver documents:** an approved set for 1, 2 and 6, a pending set for 5, and one rejected vehicle licence with a reason. `reviewed_by` is set on every non-pending document.
4. **Rides.** Routes pass through their stops. Coordinates in seed SQL use `ST_GeomFromText('POINT(lng lat)', 4326, 'axis-order=long-lat')`. Each ride's `vehicle_type` and `rate_per_km` are copies.
   - completed (Layla, 2 passengers, one stop), the FR21 leg split on a real road route: rate `0.100`, 31.21 km, A rides km 0–31.21 and B km 11.55–23.08, giving fares 1.35 and 0.40 (the doc's own 20 km example, fares 0.85 and 0.35, is tested in `tests/phase11.fare.test.js`). Every seeded route is the OSRM road geometry from `scripts/rebuild-seed-routes.js`, and the distances, fares and balances are measured along it.
   - completed with `ended_by='system'`, with one passenger whose `km_at_dropoff` is NULL and who is charged by `planned_km` (O5), plus the matching `system_review` ticket noting `GPS_FALLBACK`
   - in progress
   - available, with one accepted and one pending booking, departing now + 1 day
   - full
   - cancelled by the driver
   - expired
5. **Bookings:** every `status` (8) and every `payment_status` (4) at least once. Include:
   - a `no_show` with `arrived_at` 12 minutes before its no-show time and an `arrived_point`
   - a cash booking `disputed` with only `passenger_cash_confirmed_at`, its hold still in place (D11), and an open `cash_dispute` ticket
   - a completed wallet booking still `unpaid`, so the hold stays
6. **Wallet:** every `type` at least once, every movement following the Phase 8 ledger rules. Include a top-up that's pending, one completed, and one rejected (with a note); a withdrawal that's pending and one completed; the fare pair; a deposit forfeit pair (the no-show); a compensation pair; one commission per completed ride (with `ride_id`); a debt recovery; and a reversal of a compensation. Set the cached `wallet_balance` and `held_balance` to exactly what these rows give. Drivers 1 and 2 keep ≥ 5.00 available.
7. **Tickets:** every status. `merged` points to another ticket. An `sos` has `priority='high'` and a `location`. A `system_review` is linked to the auto-ended ride through `ride_id`. Resolved tickets have `resolved_by` and `resolution`.
8. **Audit:** one row per admin action the seed implies (approvals, top-up decisions, ban, ticket resolution).
9. **Messages:** a chat between the accepted booking's passenger and driver (`sender_id` = each). One message is older than one month, for Phase 12.
10. **OTP:** two rows for user 9's phone (one expired).
11. **Time:** historic rows use fixed UTC dates in Sep–Nov 2026. Live rows use `UTC_TIMESTAMP()` ± intervals.
12. Rebuild `ecoride_test --seed`, then ask the owner before rebuilding `ecoride --seed`.

**Expected outcome.** The seed passes every check and covers every enum value.

**Testing** (`tests/phase4.seed.test.js`)
- `run-checks.js ecoride_test` shows all PASS.
- `SELECT DISTINCT` for each enum equals the full value list, for: ride status, booking status, payment status, transaction type, ticket status, `driver_status`, and `user.status`.
- The FR21 bookings (ride R1) have fares 1.35 and 0.40, and every completed fare equals the leg-split formula.
- `bcrypt.compare('Test@1234', hash)` is true (this installs `bcrypt` now).
- Each `stops` point is within 50 m of its ride's route (`ST_Distance`).

---

### Phase 5: Data-access foundation

**Objective.** The shared pieces under `code/backend/src/` that every later phase uses.

**To-do**
1. `src/config/index.js`: loads `dotenv` from the root `.env`, reads `DB_HOST`, `DB_APP_USER`, `DB_APP_PASSWORD`, `DB_NAME` and `DB_TEST_NAME`, and throws if any are missing.
2. `src/config/rules.js` holds the doc's fixed numbers that are **not** settings:
   - limits: `MAX_PENDING_PER_PASSENGER=3`, `MAX_PENDING_PER_RIDE=8`, `MAX_ACTIVE_RIDES=4`
   - distances: `ARRIVED_RADIUS_M=150`, `MAX_STOP_DETOUR_KM=15`, `OSRM_FALLBACK_FACTOR=1.3`
   - money: `DEPOSIT_JOD='1.00'` (fixed, O1), `FARE_ROUNDING_CENTS=5`, `LATE_COMPENSATION='1.00'`
   - departure and expiry (minutes unless named): `SEARCH_MIN_LEAD_MIN=60`, `DEPARTURE_MIN_LEAD_MIN=90`, `DEPARTURE_MAX_LEAD_DAYS=7`, `REQUEST_EXPIRY_HOURS=12`, `REQUEST_EXPIRY_BEFORE_DEP_MIN=30`, `BOOKING_WINDOW_EXTRA_MIN=30`
   - trip lifecycle: `START_EARLY_MIN=15`, `START_LATE_MIN=30`, `NO_SHOW_WAIT_MIN=10`, `END_PROMPT_EXTRA_MIN=30`, `AUTO_END_EXTRA_MIN=120`, `GPS_GAP_MIN=5`
   - passenger cancellation (FR10): `FREE_CANCEL_AFTER_ACCEPT_MIN=15`, `FREE_CANCEL_MIN_BEFORE_DEP_MIN=60`, `FREE_CANCEL_EARLY_HOURS=9`
   - driver cancellation (FR18): `DRIVER_FREE_REMOVE_MIN=10`, `DRIVER_FREE_CANCEL_HOURS=12`, `LATE_CANCEL_FLAG_COUNT=3`, `LATE_CANCEL_FLAG_DAYS=30`
   - payment: `UNPAID_DEFAULT_HOURS=24`, `CASH_AUTO_PAID_HOURS=24`
   - retention and disputes: `CHAT_RETENTION_MONTHS=1`, `CHAT_MAX_CHARS=1000`, `NO_SHOW_DISPUTE_HOURS=48`, `CASH_NOSHOW_DECISION_DAYS=3`
   - re-verification: `REVERIFY_REMINDER_DAYS=[30,7]`
   - OTP: `OTP_DIGITS=5`, `OTP_TTL_MIN=5`, `OTP_MAX_ATTEMPTS=5`, `OTP_RESEND_SEC=60`, `OTP_MAX_PER_15MIN=3`, `OTP_MAX_PER_DAY=5`
   - login: `LOGIN_MAX_FAILS=5`
   - top-up review: `TOPUP_TARGET_HOURS=4`
3. `src/db/pool.js`: a `mysql2/promise` pool with `timezone: 'Z'`, `decimalNumbers: false` and `connectionLimit: 10`. Each new connection runs `SET time_zone = '+00:00'`. Exports `createPool(dbName)` and a default pool.
4. `src/db/tx.js`: `withTransaction(pool, async conn => …)`. It begins, commits, rolls back on throw, and always releases.
5. `src/db/money.js`: `toCents`, `fromCents`, `roundToStep(cents, 5)` (nearest 0.05, halves up), and `minCents`. Integers only.
6. `src/db/geo.js`:
   - `pointWkt([lng,lat])`, `lineWkt(coords)`, `parseLineWkt(wkt)`
   - SQL snippets `GEO_IN`, `pointOut(col)` and `routeOut(col)`, as in Part C rule 6
   - `boxAround([lng,lat], radiusM)`: a polygon WKT with Δlat = r/111320 and Δlng = r/(111320·cos lat)
7. `src/db/errors.js`: maps 1062 → `CONFLICT`, 3819 → `INVALID_STATE`, 1644 → `IMMUTABLE`, 1452 → `NOT_FOUND_REF`.
8. `src/db/settingRepo.js`: `getAll(conn)` → an object of strings, and `get(conn, key)`. `update(conn, key, value)` is covered in Phase 6.
9. Create empty `src/{routes,controllers,services,jobs,sockets}/` folders, each with a one-line `README.md` explaining the layer.

**Expected outcome.** Tested utilities, no business logic.

**Testing** (`tests/phase5.foundation.test.js`)
- The session time zone is `+00:00`. The connection user is `ecoride_app`.
- `withTransaction`: commit, rollback on throw, and the connection is released.
- Geo round trip `[35.9093, 31.9632]` matches to 6 decimals. `boxAround` of 1000 m contains a point 900 m away (checked with `ST_Contains`) and not one 1,500 m away.
- `roundToStep(83,5)=85`, `(33,5)=35`, `(32,5)=30`. `fromCents(toCents('0.10')*3)='0.30'`.
- `settingRepo.getAll` returns the 8 keys with the seeded values.

---

### Phase 6: Identity, admin, audit, settings

**Objective.** Data access for FR04, FR05 (audit), FR06, FR25, NFR03, and UC-01/02/07/23.

**To-do.** In `src/db/`:

1. **`userRepo.js`**
   - `findByPhone`, `findById`
   - `createInactive(conn, {fullName, phone, passwordHash})`: if an `inactive` row already has the phone, update it instead
   - `activate`, `incrementFailedLogins`, `resetFailedLogins`
   - `updateProfile(conn, id, {fullName, photoPath})`
   - `setDeviceToken`, `setLastMode`
   - `bumpTokenVersion(conn, id)`
   - `updatePassword`, which also bumps `token_version`
   - `changePhone`: bumps `token_version`; a duplicate gives 1062 → `CONFLICT`
   - `setStatus(conn, id, status)`: bumps `token_version` for `suspended` or `banned`
   - `anonymize(conn, id)`: `UPDATE user SET full_name=NULL, phone=NULL, photo_path=NULL, device_token=NULL, status='deleted', token_version=token_version+1 WHERE id=? AND wallet_balance=0 AND held_balance=0`, returning `affectedRows`. The service first checks there are no live bookings or active rides.
2. **`otpRepo.js`**
   - `countSince(conn, phone, since)`, `lastCreatedAt(conn, phone)`
   - `insert(conn, {phone, purpose, codeHash, now})`, setting `expires_at = now + 5 min`
   - `findActive(conn, phone, purpose, now)`: the newest row with `expires_at > now AND attempts < 5`
   - `incrementAttempts`
   - `consume(conn, id, now)`: `UPDATE otp_code SET expires_at = ? WHERE id = ?` with `now` (O3). The row is kept so the resend limits still count it, and the nightly `purgeOtp` job (Phase 12) deletes it after 24 h.
   - `purgeOlderThan(conn, cutoff)`
3. **`adminRepo.js`**: `findByUsername`, `findById`, `create`, `setActive` (deactivating bumps `token_version`), `bumpTokenVersion`.
4. **`auditRepo.js`**: `record(conn, {adminId, action, targetType, targetId, reason})` and `list(conn, filters)`. Actions are snake_case verbs, for example `approve_driver_document`, `ban_user`, `access_denied`, `update_setting`.
5. **`settingRepo.update(conn, key, value)`**: the service writes the audit row in the same transaction.

**Expected outcome.** All identity and admin data operations exist and are tested.

**Testing** (`tests/phase6.identity.test.js`)
- Calling `createInactive` twice on the same phone leaves one row. A phone owned by an active user gives `CONFLICT`.
- OTP: 3 inserts give `countSince(now−15m)=3`. `findActive` finds nothing at now + 6 min, after 5 attempts, or after `consume`. After `consume`, `countSince` still returns 3, because the row is kept (O3).
- `anonymize` affects 0 rows when the user has a balance and 1 when the balances are zero. Afterwards the phone can be registered again, and `chk_user_deleted` holds.
- `token_version` goes up by exactly 1 for each of: password change, phone change, ban, suspension, anonymize, admin deactivation, and an explicit bump.
- Trying to update an audit row gives `IMMUTABLE`.
- Updating a setting to `abc` gives `INVALID_STATE`.

---

### Phase 7: Driver onboarding and vehicle change

**Objective.** Data access for FR01, FR13, UC-15 and UC-18, including `pending_vehicle`.

**To-do.** **`src/db/driverRepo.js`** and **`src/db/documentRepo.js`**:

1. **`applyAsDriver(conn, userId, vehicle)`**: inserts a `driver_profile` with `driver_status='pending'` and the vehicle columns (O7). A duplicate plate gives `CONFLICT`. The service inserts the 3 documents in the same transaction.
2. **`resubmit(conn, userId, vehicle)`**: updates the vehicle columns, `driver_status='pending'`, `WHERE driver_status='rejected'`.
3. **`plateInUse(conn, plate, exceptUserId)`**: true if the plate is any other driver's `plate_number` or `pending_vehicle->>'$.plate_number'`. It's called when a change is submitted (FR13 exception 2).
4. **`requestVehicleChange(conn, userId, vehicle)`**: `UPDATE driver_profile SET pending_vehicle = CAST(? AS JSON) WHERE user_id=? AND driver_status='approved' AND pending_vehicle IS NULL`. The service inserts the new `vehicle_licence` and `insurance` documents as `pending`. While `pending_vehicle IS NOT NULL`, ride creation is blocked (UC-15 1b).
5. **`approveVehicleChange(conn, userId)`**: one statement that copies `pending_vehicle` fields into the vehicle columns (`plate_number = pending_vehicle->>'$.plate_number'`, …) and sets `pending_vehicle = NULL`, `WHERE pending_vehicle IS NOT NULL`. A duplicate plate at approval gives `CONFLICT`, as the owner required.
6. **`rejectVehicleChange(conn, userId)`**: sets `pending_vehicle = NULL`.
7. **`setDriverStatus`, `setReverificationDate`, `listDueForReverification(conn, today)`**.
8. **Documents**
   - `insert`
   - `queue(conn)`: status `pending`, ordered by `submitted_at`, joined with `user` and `driver_profile`
   - `approve(conn, id, adminId)` and `reject(conn, id, adminId, reason)`, both `WHERE status='pending'`
   - `latestApprovedExpiries(conn, driverId)`: the latest approved `driving_licence` and `vehicle_licence` expiry dates. The re-verification date is the earlier of the two (FR01).

**Expected outcome.** The complete apply → review → approve/reject → renew → change-vehicle cycle.

**Testing** (`tests/phase7.onboarding.test.js`)
- Apply with a duplicate plate gives `CONFLICT`, and the whole transaction rolls back, leaving no orphan documents.
- After approval, `reverification_date` is the earlier of the two licence expiries.
- Vehicle change: `pending_vehicle` is set, and a second request while one is pending affects 0 rows. Approval copies all 5 fields and clears the JSON. A ride created afterwards copies the new `vehicle_type`, while older rides keep theirs.
- Approving a change whose plate became taken gives `CONFLICT`, and `pending_vehicle` is unchanged.
- `plateInUse` sees plates inside another driver's `pending_vehicle`.
- Invalid `pending_vehicle` JSON (missing `seat_capacity`) gives `INVALID_STATE`.

---

### Phase 8: Wallet ledger

**Objective.** Every money movement in the doc as an atomic operation (FR03, FR09, FR17, FR18, FR22, UC-17, UC-21, NFR07).

**Ledger rules.** These are exact. D is the fixed deposit, `DEPOSIT_JOD` = 1.00 (O1). C is the `commission_per_ride` setting at the time of charging. Completed rows change `wallet_balance` by `amount` in the same transaction.

| Event | Rows (`completed` unless noted) | Hold |
|---|---|---|
| Request sent | none | passenger `held += D` (conditional) |
| Rejected / expired / cancelled while pending; free cancellation; deposit refund | none | `held -= D` |
| Accepted | none (the hold becomes the deposit) | none |
| Deposit forfeit (late passenger cancel, no-show, default) | passenger `deposit_forfeit −D`, driver `deposit_forfeit +D` | `held -= D` |
| Wallet fare paid | passenger `fare −F`, driver `fare +F` | `held -= D` |
| Cash fare paid (both confirm, or auto after 24 h) | none | `held -= D` |
| Cash disputed (D11) | none | hold stays until Support sets `paid` (release) or `defaulted` (next row) |
| Default (24 h unpaid, or Support decides) | the forfeit rows, plus passenger `fare −max(F − D, 0)`, driver not credited yet | `held -= D` |
| Debt recovery (inside top-up approval) | driver `debt_recovery +x` per defaulted booking, oldest first (see below) | none |
| Commission (ride completed with ≥ 1 completed booking) | driver `commission −C`, `ride_id` set | none |
| Late driver cancel / removal, per affected accepted passenger | driver `compensation −1.00`, passenger `compensation +1.00` | passenger `held -= D` |
| Top-up submitted | `topup +A`, `pending` (no balance change) | none |
| Top-up approved / rejected | → `completed` (balance + A, then recovery) / → `rejected` + note | none |
| Withdrawal requested | `withdrawal −W`, `pending` | `held += W` |
| Withdrawal completed / rejected | → `completed` (balance − W) / → `rejected` + note | `held -= W` |
| Reversal | `reversal`, `amount = −original.amount`, `reverses_id`, note, `processed_by` | none |

**Debt recovery.** Before approval the balance is B, after it is B + A. If B < 0, the recovered total is R = min(A, −B). Walk the passenger's defaulted bookings oldest first. For each, `outstanding = max(F − D, 0) − SUM(debt_recovery already credited for that booking)`. Credit the driver `min(outstanding, R_left)`, and continue until `R_left = 0`.

**Withdrawable amount (UC-21):** passengers get the available balance (`wallet − held`) minus D (1.00). Approved drivers get the full available balance.

**To-do.** **`src/db/walletRepo.js`**:

1. **Posting and holds**
   - `post(conn, {userId, type, amount, rideId, bookingId, note, processedBy})`
   - `hold(conn, userId, amount)`:
     ```sql
     UPDATE user SET held_balance = held_balance + ?
     WHERE id = ? AND status = 'active' AND wallet_balance >= 0 AND wallet_balance - held_balance >= ?
     ```
     Returns true or false.
   - `release(conn, userId, amount)`, `WHERE held_balance >= ?`. It throws on 0 rows, because that would be a bug.
2. **Booking money**
   - `chargeFare(conn, {passengerId, driverId, bookingId, fareCents})`: a conditional passenger debit `WHERE wallet_balance >= fare`. Returns false if the balance is too low (UC-05 5a.1).
   - `forfeitDeposit`, `payCompensation`, `chargeCommission` (a second call gives `CONFLICT` through `uq_wt_commission_ride`), `recordDefault`
3. **Top-ups**
   - `submitTopup` (a reused reference gives `CONFLICT`, FR03 exception 1)
   - `approveTopup(conn, txId, adminId)`, which includes debt recovery
   - `rejectTopup(conn, txId, adminId, note)`
4. **Withdrawals**: `requestWithdrawal(conn, {userId, amount, payoutName, payoutAlias, isApprovedDriver})`, `completeWithdrawal`, `rejectWithdrawal`.
5. **Corrections and lists**
   - `reverse(conn, {txId, adminId, note})`: only for `completed` rows
   - `listForUser`
   - `queue(conn, type)`: oldest first (UC-17)

**Expected outcome.** All money moves through one tested module, and the cached balances always equal the ledger.

**Testing** (`tests/phase8.wallet.test.js`; `checks.sql` must pass after every test)
- `hold` succeeds with exactly D available, and fails with D − 0.01 or a negative balance.
- Recovery: a passenger at −2.40 tops up 5.00, with defaults 1.40 (driver A) then 1.00 (driver B). A gets +1.40, B gets +1.00, the passenger ends at 2.60. With a 2.00 top-up: A +1.40, B +0.60, passenger −0.40.
- A reused CliQ reference gives `CONFLICT`.
- Withdrawals (D = 1.00): a passenger with 5.00 available can request 4.00 but not 4.01. A driver can request 5.00. Completing lowers both the balance and the hold. Rejecting restores the hold.
- Reversing a compensation restores both users. Reversing it again gives `CONFLICT`.
- **Concurrency:** 5 parallel `hold(1.00)` calls with 1.50 available: exactly 1 succeeds. 3 parallel 4.00 withdrawals with 10.00 available: exactly 2 succeed.

---

### Phase 9: Rides, stops, and matching

**Objective.** Ride creation and editing, and search with a MySQL spatial prefilter plus Turf.js exact checks (FR07, FR08, FR14, FR24, UC-12, UC-13, UC-22).

**To-do**
1. Install `@turf/turf`.
2. **`src/db/rideRepo.js`**
   - `create(conn, {driverId, start, end, routeCoords, stops, departureAt, estDurationMin, seats})`. Inside the same statement it copies `rate_per_km` (from the setting for the driver's vehicle type) and `vehicle_type` (from `driver_profile`). `seats_available = seats_total`. It returns `null` for a driver who is not approved or has a vehicle change waiting, and throws `RIDE_AFTER_REVERIFICATION` for a departure after the driver's re-verification date (O10).
   - `countActiveByDriver(conn, driverId)`: rides with status `available`, `full` or `in_progress`
   - `findById` (with point and route out), `listByDriver`
   - `updateBeforeAcceptance(conn, rideId, fields)`: `WHERE status IN ('available','full') AND NOT EXISTS (booking accepted/on_board)`. Can rewrite the route and stops.
   - `increaseSeats(conn, rideId, newTotal)`: adds the difference to `seats_available` and sets `status='available'`, `WHERE newTotal > seats_total`. The service checks `newTotal ≤ seat_capacity − 1`.
   - `userHasOverlap(conn, userId, from, to, {excludeBookingId, excludeRideId})`: overlaps with the user's live bookings (`accepted`, `on_board`) and with rides they drive (`available`, `full`, `in_progress`). The window is `departure_at` to `departure_at + est_duration_min + 30 min`.
3. **`src/db/searchRepo.js`: `findCandidates(conn, {pickup, dropoff, dayStartUtc, dayEndUtc, now, excludeDriverId, radiusM})`**
   ```sql
   SELECT r.id, r.departure_at, r.seats_available, r.rate_per_km, r.vehicle_type, r.est_duration_min,
          ST_AsText(r.route, 'axis-order=long-lat') AS route_wkt,
          dp.vehicle_model, dp.vehicle_color, u.id AS driver_id, u.full_name, u.photo_path
   FROM ride r
   JOIN driver_profile dp ON dp.user_id = r.driver_id
   JOIN user u ON u.id = r.driver_id
   WHERE r.status = 'available'
     AND r.departure_at >= ? + INTERVAL 60 MINUTE
     AND r.departure_at >= ? AND r.departure_at < ?
     AND r.driver_id <> ?
     AND MBRIntersects(r.route, ST_GeomFromText(?, 4326, 'axis-order=long-lat'))   -- boxAround(pickup)
     AND MBRIntersects(r.route, ST_GeomFromText(?, 4326, 'axis-order=long-lat'));  -- boxAround(dropoff)
   ```
   `radiusM` = `match_radius_km` × 1000. Also `alternativeTimes` (FR07 exception 2): the same query over the next 7 days with no day filter, limit 5.
4. **`src/services/matching.js`**, pure functions:
   - `matchRoute(routeCoords, pickup, dropoff, radiusM)`: uses `turf.pointToLineDistance` (metres) for both points, and `turf.nearestPointOnLine(...).properties.location` with pickup < dropoff
   - `fareRange(segmentKm, ratePerKm, seatsTotal)`: max = km × rate ÷ 2, min = km × rate ÷ (seats + 1), both rounded to 0.05 (FR21)
5. **`ratingSummary(conn, userId)`**: the average and count of `rating_for_driver` over completed bookings on rides the user drove, and of `rating_for_passenger` over their own bookings.

**Expected outcome.** Search returns exactly the rides the doc says it should.

**Testing** (`tests/phase9.*.test.js`)
- Turf unit tests: 900 m away matches, 1,100 m doesn't, and the reversed order doesn't.
- `fareRange(10, 0.10, 3)` gives 0.25–0.50.
- Seed search: points along the available ride's route return it, the swapped order returns nothing, a ride departing in 50 minutes is excluded, and drivers don't see their own rides.
- `EXPLAIN` lists `sp_ride_route`.
- Ride creation copies the current setting rate and the profile's vehicle type.
- `updateBeforeAcceptance` affects 0 rows once a booking is accepted. `increaseSeats` turns a full ride available.

---

### Phase 10: Booking and trip lifecycle

**Objective.** Every transition in the doc's Ride and Booking state tables (FR08, FR10, FR15, FR16, FR18, FR20, FR22, UC-03/04/14/24/26).

**To-do.** **`src/db/bookingRepo.js`** plus additions to `rideRepo`. Every function is a conditional statement whose `WHERE` names the allowed "from" states.

1. **Request checks**: `countPendingByPassenger`, `countPendingByRide`, plus `userHasOverlap` (Phase 9).
2. **`createPending(conn, {...})`**: called after `walletRepo.hold`, in the same transaction. A duplicate live booking gives `CONFLICT` through `uq_booking_live`.
3. **`accept(conn, bookingId, now)`**. Lock the booking (`SELECT … FOR UPDATE`), then:
   ```sql
   UPDATE ride SET seats_available = seats_available - 1,
                   status = IF(seats_available = 0, 'full', status)
   WHERE id = ? AND status = 'available' AND seats_available > 0;
   ```
   0 rows → `RIDE_FULL`. Then set the booking `accepted`, `accepted_at`.
   - If the ride is now full, reject the other pending requests (`reason_code='RIDE_FULL'`) and release their holds.
   - Cancel the passenger's overlapping pending requests (`cancelled_by='system'`, `reason_code='OVERLAP_ACCEPTED'`) and release their holds.
4. **Responses and cancellations**
   - `reject(conn, id, reasonCode, now)`
   - `cancelPending(conn, id, by, reason, now)`
   - `cancelAccepted(conn, id, by, reason, now)`: returns the seat, and a full ride becomes available
   - `expirePending(conn, now)`: `requested_at <= now − 12 h OR departure_at − 30 min <= now`. Returns the ids so the holds can be released.
5. **Ride lifecycle**
   - `start(conn, rideId, now)`: `WHERE status IN ('available','full') AND now BETWEEN departure_at − 15 min AND departure_at + 30 min AND EXISTS accepted booking`. Sets `started_at`.
   - `updateActualKm`
   - `end(conn, rideId, endedBy, actualKm, now)`: `WHERE status='in_progress'`
   - `cancel(conn, rideId, by, reason, now)`
   - `expireUnstarted(conn, now)`
6. **Passenger progress**
   - `markArrived(conn, id, point, now)`: `WHERE status='accepted' AND ST_Distance(pickup_point, <point>) <= 150`
   - `markOnBoard(conn, id, kmAtPickup)`: `WHERE status='accepted' AND arrived_at IS NOT NULL`
   - `markNoShow(conn, id, now)`: `WHERE status='accepted' AND arrived_at <= now − 10 min`
   - `markDroppedOff(conn, id, kmAtDropoff, now)`: `WHERE status='on_board'`. Sets `status='completed'`, `completed_at`, `payment_status='unpaid'` and the fare together. It's called only by the Phase 11 completion, so `chk_booking_completed` holds.
7. **`lateCancellationsByDriver(conn, driverId, since)`**: rides cancelled by the driver with `cancelled_at > departure_at − 12 h`, plus bookings with `cancelled_by='driver'` where `cancelled_at > accepted_at + 10 min`.

**Expected outcome.** Every allowed transition works, and every forbidden one affects 0 rows.

**Testing** (`tests/phase10.lifecycle.test.js`)
- A table-driven test over both state tables in the doc, for allowed and forbidden events. Examples: on board while pending, start at departure + 31 min, no-show 9 minutes after arrival.
- Accepting the last seat makes the ride full, auto-rejects the rest and releases their holds, and `checks.sql` passes.
- **Concurrency:** 1 seat, 2 parallel accepts → exactly 1 accepted, 1 `RIDE_FULL`.
- Expiry at exactly 12 h and at exactly departure − 30 min.
- Arrived at 149 m works, and at 151 m it doesn't.

---

### Phase 11: Fares, payments, chat, ratings, support

**Objective.** FR09, FR12, FR17, FR19, FR21, FR23, FR26, and UC-05/06/08/09/20/25.

**To-do**
1. **`src/services/fare.js`: `computeFares({ratePerKm, seatsTotal, riders: [{bookingId, kmAtPickup, kmAtDropoff, plannedKm}]})`**
   - **Segment per rider:**
     - Both km values present: `fromKm = kmAtPickup`, `toKm = kmAtDropoff`, `fallback = false`.
     - **Either value NULL (O5):** the length is `plannedKm`. `fromKm = kmAtPickup`, else `max(0, kmAtDropoff − plannedKm)`, else `0`. Then `toKm = fromKm + plannedKm` and `fallback = true`.

     These derived positions are used only for the leg split. The km columns keep what was recorded; NULL stays NULL.
   - Split at every boundary. Each leg's cost (km × rate) is shared by the riders on board in that leg plus the driver.
   - Sum exact fractions, round each passenger to 0.05, and cap at `fareRange(plannedKm, ratePerKm, seatsTotal).max`.
   - Return `[{bookingId, fareCents, fallback}]`.
2. **When km values are left NULL.** The future live-tracking service records `km_at_pickup` at On board and `km_at_dropoff` at Dropped off from the GPS running total. It writes **NULL** for `km_at_dropoff` if there was a GPS gap longer than `GPS_GAP_MIN` (5 min) between that passenger's boarding and drop-off (FR21 exception 1). That makes the O5 fallback apply.
3. **Ride completion service `completeRide(conn, rideId, endedBy, actualKm, now)`**, one transaction:
   - If `actualKm` is missing, use the route length, `ST_Length(route) / 1000`, rounded to 0.01. Store it in `ride.actual_km` (O5).
   - Riders still on board at a driver's End Ride get `km_at_dropoff = actual_km`. When `endedBy='system'`, riders not marked dropped off keep `km_at_dropoff = NULL`, so they're charged by `planned_km` (FR16 exception 2).
   - Compute fares, and `markDroppedOff` each with its fare.
   - **Support note (O5).** If any rider had `fallback = true`, or the route length replaced `actual_km`, the ride's open `system_review` ticket gets a line appended to `description`, for example `GPS_FALLBACK booking 41: km_at_dropoff missing, charged by planned_km`. If no such ticket exists, one is created (`user_id` = driver, `ride_id`, `priority='normal'`). The audit log can't hold this note, because `audit_log.admin_id` is NOT NULL and these are system events.
   - Wallet bookings: `chargeFare`. If it returns false, the booking stays `unpaid`.
   - `chargeCommission` if ≥ 1 completed booking.
   - `rideRepo.end`.

   An earlier single drop-off during the ride uses the same fare function with the legs known so far, capped the same way.
3. **Payment state**
   - `changePaymentMethod(conn, id, method)`: `WHERE (payment_status IS NULL OR payment_status = 'unpaid')`. Switching to wallet clears both cash timestamps.
   - `confirmCashByPassenger`, `confirmCashByDriver`
   - `markPaid` (releases the hold)
   - `markDisputed(conn, id)`: `WHERE payment_status='unpaid' AND passenger_cash_confirmed_at IS NOT NULL AND driver_cash_confirmed_at IS NULL`. The service also creates a `cash_dispute` ticket in the same transaction.
   - `markDefaulted`
4. **`src/db/messageRepo.js`**
   - `send(conn, {bookingId, senderId, body, now})`: an `INSERT … SELECT` that succeeds only if the booking is `accepted` and `senderId` is its passenger or its ride's driver
   - `listForBooking`
   - `purgeOlderThan(conn, cutoff)`
5. **Ratings**: `rateDriver` / `ratePassenger`, `WHERE status='completed' AND payment_status='paid' AND rating_for_driver IS NULL` (or `rating_for_passenger IS NULL`). Ratings can't be edited.
6. **`src/db/ticketRepo.js`**
   - `create`: SOS forces `priority='high'`
   - `queue(conn, {status})`: ordered by `priority='high' DESC, created_at`
   - `setStatus`, `merge(conn, id, intoId)`, `resolve(conn, id, adminId, resolution)`
   - `noShowDisputeAllowed(conn, bookingId, now)`: within 48 h of the no-show

**Expected outcome.** Every booking can be settled as the doc says.

**Testing** (`tests/phase11.*.test.js`)
- The doc example gives A 0.85 and B 0.35, and B gets 0.65 of the 1.00 deposit back. One rider on 10 km at 0.10 pays 0.50. The cap applies when the actual distance is far above planned.
- O5 fallback:
  - A rider with `kmAtDropoff = null` and `plannedKm = 10` on a 0.10 ride, riding alone, pays 0.50 and is flagged `fallback`.
  - The completion appends a `GPS_FALLBACK` line to the ride's `system_review` ticket, creating the ticket if needed.
  - A ride completed with no `actualKm` stores `ST_Length(route)/1000` and is also noted.
- Settlement on a fresh ride:
  - wallet booking paid, hold released
  - cash booking, both confirm → hold released
  - disputed → hold kept and a ticket created
  - commission charged once
  - `checks.sql` passes
- Chat: a pending booking affects 0 rows, a stranger as sender affects 0 rows, 1,001 characters is rejected.
- A second rating affects 0 rows, and a rating before payment affects 0 rows.
- The SOS ticket is first in the queue. A self-merge gives `IMMUTABLE`.

---

### Phase 12: Scheduled-job functions

**Objective.** The doc's time-based rules as tested functions of `now` (wiring them to node-cron belongs to the API work).

**To-do.** `src/jobs/*.js`, each `async (pool, now)`, transactional, returning `{affected}`:
1. **`expireRequests`**: expire the pending requests and release their holds.
2. **`expireRides`**: unstarted rides past departure + 30 min become expired. Accepted bookings are cancelled (`system`, `RIDE_EXPIRED`) and their deposits refunded, and the driver pays each 1.00 compensation (FR16 exception 1). Pending requests are cancelled and released.
3. **`autoEndRides`**: `in_progress` past `departure_at + est_duration_min + 120 min` → `completeRide(..., 'system')`, plus a `system_review` ticket (`user_id` = driver, `ride_id`).
4. **`defaultUnpaid`**: completed, `unpaid`, `completed_at ≤ now − 24 h` → default.
5. **`autoPaidCash`**: `passenger_cash_confirmed_at ≤ now − 24 h`, driver silent, `unpaid` → paid, hold released.
6. **`reverificationSweep`** (daily): returns the drivers due a reminder at exactly 30 or 7 days. Approved drivers with `reverification_date < today` become `suspended`.
7. **`flagLateCancellers`**: ≥ 3 late cancellations in 30 days and no open `system_review` for that driver → create one.
8. **`purgeChat`** (daily): delete messages older than 1 month.
9. **`purgeOtp`** (nightly, O3): delete OTP rows with `created_at < now − 24 h`.
10. **`rideReminders`**: read-only. The rides due a reminder in `[now, now + 1 min)`: departure − 15 min, at departure, and arrival + 30 min.

**Expected outcome.** Every job is safe to run repeatedly.

**Testing** (`tests/phase12.jobs.test.js`): for each job, set up rows, run it at a chosen `now`, and check the results. **Run it again with the same `now` and expect `affected = 0`.** `checks.sql` passes after each.

---

### Phase 13: Reports

**Objective.** FR05 and UC-19: Revenue, Active Users, Completed Rides, Carbon Reduction.

**To-do.** **`src/db/reportRepo.js`**, with `[from, to)` in UTC:
1. **`revenue`**: the sum of `−amount` for completed `commission` rows in range, minus completed `reversal` rows of commissions. Also the number of rides charged.
2. **`activeUsers(conn, endDate)`** (FR05/UC-19, O2): the number of distinct users with a completed booking as passenger (`booking.completed_at`) or a completed ride as driver (`ride.ended_at`) in `[endDate − INTERVAL 12 MONTH, endDate)`. `endDate` is the end of the selected range.
3. **`completedRides`**: the count, plus the count by `ride.vehicle_type`.
4. **`carbonInputs`**: per completed ride: `vehicle_type`, `actual_km`, and Σ `COALESCE(km_at_dropoff − km_at_pickup, planned_km)` over its completed bookings (the O5 fallback).
5. **`src/services/carbon.js`**:
   - `personKm = actual_km + Σ passenger km`
   - `baseline = personKm × ef_petrol`
   - `actual = actual_km × ef_<vehicle_type>`
   - `avoided = baseline − actual`
   - totals, plus `co2PerPersonKm = Σ actual / Σ personKm`, compared with `ef_petrol`

   EF values come from the current settings.

**Expected outcome.** Report numbers come straight from the ledger and ride data.

**Testing** (`tests/phase13.reports.test.js`): expected values are worked out by hand from the Phase 4 seed. For ride R1 (electric, 31.21 km, riders 31.21 km and 11.53 km): person-km 73.95, baseline 73.95 × 0.170 = 12.5715 kg, actual 31.21 × 0.080 = 2.4968 kg, avoided 10.0747 kg. The doc's own example (20 km, riders 20 km and 10 km: person-km 50, avoided 6.90 kg) is checked by the pure `computeCarbon` test. An empty range returns zeros.

---

### Phase 14: Performance, MySQL 8.4 run, handover

**Objective.** Meet NFR02/NFR06 at the doc's scale, confirm 8.4 compatibility (D8), and document everything.

**To-do**
1. **Volume data.** `scripts/load-volume.js ecoride_test` (refuses any other database) inserts 2,000 users (400 approved drivers), 6,000 rides over 60 days around Amman (routes of 3–6 points), 15,000 bookings in realistic states, and the matching ledger rows. Then `checks.sql` runs.
2. **Timing.** 20 runs each of the hot queries, recording p95:
   - search (with Turf)
   - pending counts
   - overlap check
   - accept
   - `expirePending`
   - each 30-day report

   Target: < 300 ms per DB call, leaving room in the doc's 3 s end-to-end goal, which the API phase checks with k6. A slow query gets only the index its `EXPLAIN` shows is missing, added to `schema.sql`, then re-test.
3. **MySQL 8.4 run.** The owner chooses how to install 8.4. Point `DB_HOST`/`MYSQL_BIN` at it, rebuild with `--seed`, and run `npm test`. Fix any incompatibility in `schema.sql`.
4. **Documentation.**
   - Write `code/DataBase/README.md`: how to rebuild, check and test, and what each file is for.
   - Update `CLAUDE.md`.
   - Produce a doc sync list for the owner:
     - FR05 EF ratios
     - FR03/FR09/FR13 amounts now configurable
     - UC-11 admin alerts
     - section 4.5 and 4.5.2 figure status
     - class-diagram fields that are computed
     - FR05/FR21 could mention the O5 fallback note on the support ticket
5. Ask the owner, then rebuild `ecoride` from the final files.

**Expected outcome.** A complete, verified database layer, ready for the API, services and Socket.io work.

**Testing**
- `npm test` passes on 8.0.46 and on 8.4.
- `npm run test:coverage` passes with `coverageThreshold.global.lines = 60` added to `jest.config.js` (NFR05, O8).
- `checks.sql` passes after the seed, after the volume load, and on the rebuilt `ecoride`.
- The p95 table is included in the report, with every query under target.
- Following `code/DataBase/README.md` from scratch works.
