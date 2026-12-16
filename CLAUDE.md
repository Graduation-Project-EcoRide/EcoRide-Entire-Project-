# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Current state

EcoRide is an eco-friendly ride-sharing platform (electric/hybrid vehicles, Jordan), a university graduation project. The database layer is finished ([documentation/database-roadmap.md](documentation/database-roadmap.md): every owner decision in Part B, the rules in Part C). The backend is built except phase B27 (see Backend status below): backend work follows [documentation/backend-roadmap.md](documentation/backend-roadmap.md) one phase at a time (progress table at the top), and the owner decisions for the backend are in [documentation/backend-fixes.md](documentation/backend-fixes.md). Read both roadmaps' rules before doing any database or backend work.

- **Source of truth for requirements:** `documentation/EcoRide x4.docx` (FR/NFR/UC numbers in the roadmaps refer to it; use its text, not its outdated pictures). Do not edit it without the owner's approval. The `~$...docx` files are Word lock files, not content.
- **Source of truth for the database design:** `code/DataBase/Schema diagram.md` (Mermaid ERD, 12 tables: user, otp_code, driver_profile, driver_document, ride, booking, message, wallet_transaction, support_ticket, admin, audit_log, setting) and `code/DataBase/schema.sql`. Class diagram: `documentation/classDiagram.md`.
- **Phase workflow:** finish one roadmap phase, run its tests, report what was done and the results, then stop and ask the owner before the next phase. Never start the next phase on your own.
- **Backend status (2026-12-01):** backend phases B1–B26, B28 and B29 are done; only **B27 (WhatsApp Cloud API OTP sender) is left**, postponed until the owner's Meta account (M7) exists (F25). The API (Express 5, `/api/v1`, `docs/openapi.yaml`), Socket.io (`docs/socket-events.md`), the GPS tracker (`src/sockets/tracker.js`, in memory), node-cron scheduler (`src/jobs/scheduler.js`, Asia/Amman) and push (FCM) are built. Key backend rules: business time comes from `req.now` (whole seconds, a fake clock in tests), never `new Date()` in services; services return `{ result, notifications }` and controllers dispatch notifications only after the transaction commits; after `bookingRepo.lockRideOf` re-read decision data `FOR UPDATE` (snapshot rule) and wrap transactions with `retryOnDeadlock`; responses are `{data, meta?}` / `{error:{code,message,details}}` with money as 2-decimal strings. Tests: `tests/` (DB phases), `tests/api/bNN.*` (API phases), `tests/e2e/*` (12 user flows on a real HTTP + Socket.io stack, `tests/helpers/e2e.js`); fakes allowed only for OTP, push and maps (F16). Load test: `load/` (k6, results in `load/RESULTS.md`). F52: a partial passenger withdrawal keeps 1 JOD (UC-21), but withdrawing the whole available balance is allowed, so the wallet can be emptied and the account deleted (UC-23).
- **Database status:** All 14 database roadmap phases are done and verified. `ecoride` (the real database) and `ecoride_test` are both current (schema, 5 triggers, seed); `checks.sql` passes on both. Tests passed on MySQL 8.0.46 and on 8.4.13 (806 of 806 each) at the end of the database roadmap; after backend phase B1 the suite is 809 of 809 on 8.0.46; the 8.4 results and the query timings (every p95 under 300 ms) are in `code/DataBase/performance.md`, and how to repeat the 8.4 run is in `code/DataBase/README.md`. Since then, owner decision O14 (backend phase B1) replaced `uq_wt_cliq_reference` with the generated helper `wallet_transaction.live_cliq_reference` and `uq_wt_live_cliq_reference`, so a rejected top-up's CliQ reference can be submitted again. `src/db` has the pool, tx, money, geo, errors and the user, otp, admin, audit, setting, driver, document, wallet, ride, search, rating, booking, payment, message, ticket and report repos; `src/services` has `matching.js` (Turf), `search.js`, `fare.js`, `payments.js`, `completion.js`, `topups.js` (approve a top-up, then pay the passenger's unpaid wallet bookings oldest first), `suspension.js` (a suspended or banned driver's unstarted rides are cancelled by the system with full deposit refunds) and `carbon.js`; `src/jobs` has the 10 scheduled jobs (`async (pool, now)`, listed in `src/jobs/index.js`, run by `src/jobs/scheduler.js`). LOCK ORDER: any code that changes a booking's status must lock the ride first (ride -> booking -> user), see the header of `src/db/bookingRepo.js`; the top-up service takes booking locks before wallet locks. Bookings hold the 1.00 deposit through walletRepo. TEST ISOLATION: Jest runs one file at a time (`maxWorkers: 1`) because every file shares `ecoride_test`; a test must never leave committed changes behind. Tests that commit (phase1, phase8, phase10, phase11 settlement, phase12 jobs and follow-ups, phase14 volume) rebuild `ecoride_test --seed` in `afterAll`; never give a job or `expirePending` a far-future `now` on the real pool unless the file rebuilds afterwards, because those functions act on every due row in the database, seeded rows included. Any test that runs a script with the name `ecoride` must do so with `DB_PORT=1` (an unreachable port), so it can never touch the real database even if a guard breaks. Job tests use `txPool()` from `tests/helpers/scenario.js` to run jobs inside a rolled-back transaction.

## Layout

- `code/DataBase/`: the diagram, `schema.sql` (12 tables, 8 setting rows, 5 triggers), `seed.sql` (test data, password `Test@1234`), `checks.sql` (6 consistency checks), `README.md` (how to rebuild, check and test), `performance.md` (query timings).
- `documentation/`: `database-roadmap.md` (the finished database plan and every owner decision), `backend-roadmap.md` (the backend plan, rules and progress), `backend-fixes.md` (backend owner decisions F1–F51, and the changes the owner makes in the requirements document), `classDiagram.md`, `EcoRide x4.docx`.
- `code/backend/`: Node.js (CommonJS). `scripts/` holds the database, admin, load and smoke tools, `tests/` the Jest tests (`api/`, `e2e/`, `fakes/`, `helpers/`), `docs/` the OpenAPI file and socket events, `load/` the k6 test, and `src/{routes,controllers,services,db,jobs,sockets,notifications,integrations,serializers}`. Full layout and every command in `code/backend/README.md`.
- `.env` (project root): credentials for MySQL, JWT, Firebase and the other secrets. Never print it, log it, or commit it. The scripts read it through `dotenv`.

## Database

- MySQL 8.0.46 for development (also tested on 8.4.13 LTS: all tests pass). CHECK constraints are enforced and spatial columns use SRID 4326.
- Two databases: `ecoride` (the real one) and `ecoride_test` (all automated tests run here only).
- Two accounts, both configured in `.env`:
  - `root` (`DB_USER`): admin scripts only (`create-app-user.js`, `reset-db.js`).
  - `ecoride_app` (`DB_APP_USER`): the backend, the tests and the checks. It has SELECT, INSERT, UPDATE and DELETE on both databases and no DDL rights.
- **Rebuilding `ecoride` drops it.** Ask the owner in chat every time, and pass `--confirm-drop` only after they say yes. Rebuild `ecoride_test` freely.
- Ask the owner before anything that drops, deletes, or alters tables or data in `ecoride`.
- Conventions (full list in roadmap Part C): money as DECIMAL (integer cents in JS); geometry written and read with `'axis-order=long-lat'`; every DATETIME in UTC and no `NOW()` in code (pass `now` in); repository functions take the connection first; money and seat rules are conditional `UPDATE ... WHERE` statements.

## Commands (run from `code/backend`)

- `npm run db:reset -- <ecoride|ecoride_test> [--seed] [--confirm-drop]`: rebuild a database from `schema.sql` (and `seed.sql`). `ecoride` is refused without `--confirm-drop`.
- `npm run db:checks -- [ecoride|ecoride_test]`: run the consistency queries in `checks.sql` (default `ecoride_test`). Exits 1 if any check fails.
- `npm test`: Jest, one process, rebuilds `ecoride_test` first once the SQL files exist.
- `npm run test:e2e`: only the 12 end-to-end flows.
- `npm run test:coverage`: Jest with coverage. Fails below 60% lines overall or in `src/services` (NFR05).
- `npm start` / `npm run dev`: the server (port 3000). `npm run lint`. `npm run smoke:maps` (OSRM/Nominatim Docker containers must run) and `npm run smoke:fcm`. `npm run load:setup` then k6 `load/search-booking.js` (see `load/RESULTS.md`).
- `npm run db:volume` / `npm run db:timing`: load the document-scale volume data into `ecoride_test` (2,000 users, 6,000 rides, 15,000 bookings; refuses any other database) and time the hot queries (p95 against 300 ms). Rebuild `ecoride_test --seed` afterwards.
- `DB_PORT` (optional, default 3306) and `MYSQL_BIN` in `.env` point every script and test at another server, for example MySQL 8.4 beside 8.0. See `code/DataBase/README.md`.
- `node scripts/create-app-user.js`: one-time setup of `ecoride_test` and the app user (safe to re-run).

## Schema notes (from the diagram and owner decisions)

- Drivers are rows in `user` plus a `driver_profile` row (one registered vehicle). A vehicle change is stored in `driver_profile.pending_vehicle` (JSON) until the Verification admin approves it. A ride's driver is `ride.driver_id` and it keeps its own `vehicle_type` and `rate_per_km` copies.
- Wallet is a ledger (`wallet_transaction`, signed amounts) with `wallet_balance` and `held_balance` cached on `user`. The 1 JOD deposit is a fixed backend constant (`DEPOSIT_JOD`). Rates, emission factors, commission, driver minimum balance and match radius are admin-editable rows in `setting`.
- `otp_code` has no foreign key on purpose (used before a user exists). A used code is expired, not deleted. Passwords and OTP codes are `CHAR(60)` bcrypt hashes. Driver documents are stored by path in private storage.
- `audit_log` and `wallet_transaction` are append-only (enforced by triggers from Phase 3). Corrections are reversal rows.
- Login tokens carry `token_version` (on `user` and `admin`) so they can be revoked.
- `ride.cancelled_by` is `ENUM('driver','support','system')`: a driver's suspension or ban cancels their unstarted rides as `system` with `cancel_reason='driver_suspended'` (full deposit refunds, no compensation, not a late cancellation).
- FR01: a ride may not depart after the driver's `reverification_date` (Jordan calendar date; the date itself is allowed): `RideError` `RIDE_AFTER_REVERIFICATION` from `rideRepo.create` and `updateBeforeAcceptance`. The seed drivers re-verify on 2033-12-31.
