# Load test results: ride search and booking (NFR02, backend phase B28)

**Requirement (NFR02):** 95% of search and booking answers within 3 seconds with 100 concurrent users, at the NFR06 data scale.

**Verdict: every threshold passed**, by a wide margin.

| Threshold | Limit | Result | Passed |
|---|---|---|---|
| `http_req_duration{name:search}` p95 | < 3000 ms | **47.5 ms** | yes |
| `http_req_duration{name:book}` p95 | < 3000 ms | **86.1 ms** | yes |
| `http_req_failed` rate | < 1% | **0.08%** (22 of 26,544 requests, see below) | yes |

## The run

- **Date:** 2026-12-01.
- **Machine** (the same one runs the server, MySQL and k6, so these are conservative numbers: k6 and MySQL share the CPU with the server): Windows 11 Pro, Intel Core i5-11300H @ 3.10 GHz (4 cores, 8 threads), 15.8 GB RAM.
- **Software:** Node.js 24, MySQL 8.0.46, k6 v2.4.0. The server ran on `ecoride_test` with `SCHEDULER_ENABLED=false`, `NODE_ENV=development` and `OTP_TRANSPORT=console`. **B27 (the WhatsApp sender) was not built yet, so the run did not use `NODE_ENV=production OTP_TRANSPORT=whatsapp`.** Search and booking never touch the OTP sender, so this does not change the result; run it again once B27 exists if you want the exact roadmap command line.
- **Data volume** (`npm run db:reset -- ecoride_test --seed`, `npm run db:volume`, `npm run load:setup`): 2,130 users, 6,210 rides (of which 200 depart tomorrow, along 10 corridors across Amman, 3 seats each), 15,016 bookings, 13,628 ledger rows. The 6 consistency checks passed before the run.
- **Load:** `k6 run load/search-booking.js`: a 30 s ramp from 0 to 100 users, then 100 users for 3 minutes (3 min 31 s in all). Each user is one of 100 passengers with 50.00 JOD. Every round it searches tomorrow's rides on one of 50 routes; one round in five it also requests the first ride found and cancels that request at once; then it sleeps 1 s.

## Numbers (milliseconds)

| Tag | requests | median | p90 | p95 | p99 | max |
|---|---|---|---|---|---|---|
| `search` | 18,883 | 18.1 | 35.4 | 47.5 | 201.5 | 426.2 |
| `book` | 3,841 | 17.4 | 65.7 | 86.1 | 217.8 | 459.8 |
| all requests (search, book, cancel, health) | 26,544 | 17.9 | 43.7 | 63.9 | 202.0 | 459.8 |

- **Throughput:** 125.8 requests per second, 89.5 rounds per second.
- **Server errors:** 0 (the server log had no error lines).
- **Checks:** every search answered 200 and every cancel answered 200. Of the booking requests, 22 of 3,841 (0.57%) were refused with **`422 RIDE_PENDING_LIMIT`**, the rule that a ride holds at most 8 waiting requests (FR15). The test causes it: every user searching a corridor books the same first ride, so on a busy moment 8 requests are waiting on one ride. It is a correct business answer, not a fault, and it is the only reason `http_req_failed` is above 0. Two earlier runs showed the same: 25 refusals each. The first run only showed that some bookings were not 201; the second logged the answers and found they were all `RIDE_PENDING_LIMIT`, and the script now counts and prints refusals by code (`booking_refused`).

## What this says

The slowest request in the whole run took 0.46 s: even the maximum is about 6 times below the 3 s limit for the 95th percentile. The database queries measured in `code/DataBase/performance.md` (every p95 under 300 ms) and the Turf exact match on top of them stay far below the limit at 100 concurrent users on a laptop. No index or schema change was needed.

## How to run it again

```
npm run db:reset -- ecoride_test --seed
npm run db:volume
npm run load:setup
# start the server on the test database (no scheduler), in one terminal:
DB_NAME=ecoride_test SCHEDULER_ENABLED=false NODE_ENV=development OTP_TRANSPORT=console npm start
# in another terminal:
k6 run --summary-export=load/summary.json --summary-trend-stats="avg,min,med,p(90),p(95),p(99),max" load/search-booking.js
# afterwards: stop the server and reset the test database
npm run db:reset -- ecoride_test --seed
```

`load:setup` writes `load/tokens.json` (working tokens: git-ignored) and `load/searches.json` (the date to search is tomorrow's Jordan date at the time of setup, so run the test the same day).
