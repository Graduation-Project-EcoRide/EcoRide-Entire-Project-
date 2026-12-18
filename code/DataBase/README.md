# EcoRide database

The database layer of EcoRide: the schema, the test data, the consistency checks, and the tools to rebuild and test them. The data-access code that uses it is in `code/backend/src/db`, `src/services` and `src/jobs`.

- **Design:** `Schema diagram.md` (12 tables) is the source of truth. `schema.sql` adds keys, enums, CHECKs, indexes, triggers and the 8 starting settings. The plan and every owner decision are in `documentation/Archive/database-roadmap.md`.
- **Engine:** MySQL 8.0.46 for development, MySQL 8.4 LTS tested once before deployment (see "Running on MySQL 8.4").

## What is in this folder

| File | What it is |
|---|---|
| `Schema diagram.md` | The Mermaid ER diagram. Do not change it without the owner's approval. |
| `schema.sql` | Drops and recreates the database: 12 tables, 3 generated helper columns, CHECK constraints, 5 triggers, and the 8 `setting` rows. |
| `seed.sql` | Test data that covers every state: 5 admins, 10 users (password `Test@1234` for all), 5 driver profiles, 10 rides, 16 bookings, 35 ledger rows, tickets, chat, OTP codes. Times are fixed UTC dates in Sep to Nov 2026, except the "live" rows, which are relative to the moment the seed is loaded. |
| `checks.sql` | 6 consistency queries; each returns rows only when something is wrong (balances equal the ledger, holds equal the bookings, seats add up, and so on). |
| `performance.md` | The latest query timings (written by `npm run db:timing -- --write`). |

## The tables, in one line each

`user` (also drivers and passengers; wallet balance and held deposit are cached sums of the ledger) · `otp_code` · `driver_profile` (one registered vehicle; a later change waits in `pending_vehicle`) · `driver_document` · `ride` (keeps its own copy of the rate and vehicle type) · `booking` (one per passenger per ride; holds the 1.00 deposit while live) · `message` (chat) · `wallet_transaction` (the append-only ledger, signed amounts) · `support_ticket` · `admin` · `audit_log` (append-only) · `setting` (rates, emission factors, commission, driver minimum balance, match radius).

Rules enforced by the database itself: the audit log and the ledger cannot be edited or deleted (triggers, even for root); a ticket cannot be merged into itself; one live booking per passenger per ride and one commission per ride (unique keys); every CHECK in `schema.sql` (statuses, signs of amounts, JSON shape of `stops` and `pending_vehicle`, phone format `+9627XXXXXXXX`).

## Conventions

- Money: `DECIMAL`, and integer cents in JavaScript (`src/db/money.js`). The 1.00 deposit is a constant (`DEPOSIT_JOD`), not a setting.
- Every DATETIME is UTC. Each connection runs `SET time_zone = '+00:00'`. Code never calls `NOW()`: functions take a `now`.
- Geometry is SRID 4326, written and read with `'axis-order=long-lat'`, so JavaScript always uses `[lng, lat]`.
- Money and seat rules are conditional `UPDATE ... WHERE`; 0 affected rows means the rule said no.
- **Lock order:** anything that changes a booking's status locks the ride first (ride, then booking, then user). See the header of `code/backend/src/db/bookingRepo.js`.

## Accounts and databases

| | |
|---|---|
| `ecoride` | The real database. Rebuilding it **drops it**, so it always needs the owner's yes and `--confirm-drop`. |
| `ecoride_test` | The one every automated test uses. Rebuild it freely. |
| `root` (`DB_USER`) | Admin scripts only (`create-app-user.js`, `reset-db.js`). |
| `ecoride_app` (`DB_APP_USER`) | The backend, the tests and the checks: SELECT, INSERT, UPDATE and DELETE on both databases, no DDL rights. |

Credentials live only in the `.env` file at the project root (never commit it, never print it):

```
DB_HOST=localhost            DB_USER=root             DB_PASSWORD=...
DB_NAME=ecoride              DB_TEST_NAME=ecoride_test
DB_APP_USER=ecoride_app      DB_APP_PASSWORD=...
MYSQL_BIN=C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe
DB_PORT=3306                 (optional; set it only to use another server)
```

## From scratch

Requirements: MySQL 8.0.46 running locally, Node.js (developed on v24), npm. All commands run from `code/backend`.

```
npm install
node scripts/create-app-user.js            # once: creates ecoride_test and the ecoride_app account (safe to run again)
npm run db:reset -- ecoride_test --seed    # build ecoride_test from schema.sql + seed.sql
npm run db:checks -- ecoride_test          # expect: "All 6 checks passed on ecoride_test"
npm test                                   # all test files, one at a time
npm run test:coverage                      # fails below 60% line coverage (NFR05)
```

To (re)build the real database, only after the owner agrees: `npm run db:reset -- ecoride --seed --confirm-drop`, then `npm run db:checks -- ecoride`.

## Commands

| Command | What it does |
|---|---|
| `npm run db:reset -- <ecoride\|ecoride_test> [--seed] [--confirm-drop]` | Rebuild from `schema.sql` (and `seed.sql`). `ecoride` is refused without `--confirm-drop`. |
| `npm run db:checks -- [ecoride\|ecoride_test]` | Run `checks.sql`. Exit code 1 if any check returns rows. |
| `npm test` | Jest. It rebuilds `ecoride_test` with the seed first. Files run one at a time (`maxWorkers: 1`) because they share that database. |
| `npm run db:volume` | Load the document-scale data into `ecoride_test` (see below). Refuses any other database. |
| `npm run db:timing -- [--runs=20] [--target=300] [--write]` | Time the hot queries on the volume data. Refuses any other database. |

## Volume data and timing (performance)

```
npm run db:reset -- ecoride_test --seed
npm run db:volume                          # 2,000 users (400 drivers), 6,000 rides over 60 days, 15,000 bookings, the matching ledger; then runs checks.sql
npm run db:timing -- --write               # 20 runs of each hot query, p95 against 300 ms, saved to performance.md
npm run db:reset -- ecoride_test --seed    # put the small seed back
```

The loader writes a consistent end state (balances equal ledgers, holds equal bookings, seats equal bookings, a commission for every completed ride) and the checks prove it. The data is seeded, so the same options give the same data.

## Running on MySQL 8.4

MySQL 8.4 LTS has been tested (D8): schema, seed, checks and all tests pass on **8.4.13** and on **8.0.46** (results in `performance.md`). Run it again before deployment, or after any schema change, like this. 8.4 runs beside 8.0 as a normal process on another port, so it cannot interfere with the 8.0 service on 3306.

1. Download the "Windows (x86, 64-bit), ZIP Archive" of MySQL 8.4 LTS from dev.mysql.com (it was `mysql-8.4.13-winx64.zip`) and extract it to `C:\mysql84`.
2. Initialise and start it (from a terminal; leave it running):
   ```
   mysqld --initialize-insecure --basedir=C:\mysql84\mysql-8.4.13-winx64 --datadir=C:\mysql84\data --console       (once)
   mysqld --basedir=C:\mysql84\mysql-8.4.13-winx64 --datadir=C:\mysql84\data --port=3307 --bind-address=127.0.0.1 --mysqlx=OFF --skip-log-bin --console
   ```
3. Give its `root` a password (the scripts need one): `mysql --protocol=tcp -P 3307 -u root -e "ALTER USER 'root'@'localhost' IDENTIFIED BY '<password>'"`.
4. In a **new** terminal, in `code/backend`, set these variables for that terminal only (do not edit `.env`; the app user and database names still come from it):
   ```
   DB_PORT=3307   DB_USER=root   DB_PASSWORD=<the 8.4 root password>   MYSQL_BIN=C:\mysql84\mysql-8.4.13-winx64\bin\mysql.exe
   ```
5. `node scripts/create-app-user.js`, then `npm run db:reset -- ecoride_test --seed`, `npm run db:checks -- ecoride_test` and `npm test`. Optionally `npm run db:volume` and `npm run db:timing`.
6. Stop it with `mysqladmin --protocol=tcp -P 3307 -u root -p shutdown`, and close the terminal that had the variables.

One known difference: a row that points at a parent that does not exist is error 1216 on 8.0.46 and 1452 on 8.4. The code maps both to `NOT_FOUND_REF` and the tests accept both.

## The scheduled jobs and the services

`code/backend/src/jobs/index.js` lists the 10 jobs and how often each should run (every minute: expire requests, expire rides, auto-end rides, ride reminders; hourly: default unpaid, auto-pay cash, flag late cancellers; daily: re-verification sweep, purge chat; nightly: purge OTP). Each is `async (pool, now)`, safe to run again, and returns what it did plus the notifications to send; wiring them to node-cron and sending the notifications belong to the API work.

## If something goes wrong

- **A check fails:** the query that failed names the rows; the check names are in `checks.sql`.
- **`npm test` fails after an interrupted run:** rebuild with `npm run db:reset -- ecoride_test --seed`.
- **"Refusing to rebuild ecoride":** that is the safety rule, not a bug. Ask the owner, then add `--confirm-drop`.
- **A test left data behind:** the rule is that no test may. Tests that commit rebuild the test database in `afterAll`, and the leak audit in the Phase 14 report ran every file alone to prove it.
