# Archive summary

Created 2026-12-19. This folder holds the **finished planning documents** of EcoRide. They were moved here **without any change to their text** (`git mv`, same size, same content), so nothing was lost; the unmodified originals are also in the git history of the repository (commit `813de3b` and earlier).

What is still to do is **not** in this folder: it is in [`../PENDING_WORK.md`](../PENDING_WORK.md).

## What was archived

| File | What it contains | State when archived | Where its information lives now |
|---|---|---|---|
| [`database-roadmap.md`](database-roadmap.md) (860 lines) | The database plan: the review of the requirements (Part A), every owner decision for the database (Part B: D1–D13, O1–O14), the rules every phase follows (Part C), and the 14 phases (schema, triggers, seed data, repositories, wallet, rides, bookings, fares, jobs, reports, performance, MySQL 8.4 run). | **Finished.** All 14 phases done and verified on 2026-11-29. | The result is `code/DataBase/` (`schema.sql`, `seed.sql`, `checks.sql`, `Schema diagram.md`, its `README.md` and `performance.md`). The decisions and rules stay valid and are cited by `CLAUDE.md` and the READMEs, so the file is kept whole. Its list of text to change in X4 (Part A, item 4) is now in `PENDING_WORK.md`, section A. |
| [`backend-roadmap.md`](backend-roadmap.md) (2,206 lines) | The backend plan: the rules for the agent, the things the owner sets up by hand (M1–M9), the progress table (B1–B30), the rules of Part C (formats, lock order, time rule, test doubles), and the specification of every phase B1–B29. | **Finished except B27** (WhatsApp OTP sender, waits for the owner's Meta account). B30 (map tile proxy) was added later. | The result is `code/backend/` (`README.md`, `docs/openapi.yaml`, `docs/socket-events.md`, `load/RESULTS.md`). The owner's later decisions are in `../backend-fixes.md` (F1–F58). B27 and the deployment are in `PENDING_WORK.md`, section B. |
| [`admin-roadmap.md`](admin-roadmap.md) (410 lines) | The admin website plan: progress table (A1–A10), the rules (Part A), the decisions AD1–AD8 (Part B), the table of how each admin action reaches the phone (Part C), the backend and mobile changes it needed (Part D), the ten phases with their "as built" notes and the review of A4 to A8. | **Built** on 2026-12-17/18; every phase is marked "waiting for the owner's approval". | The result is `code/admin/` (see its `README.md`). The open decisions and remaining work are in `PENDING_WORK.md`, sections C and D. |

## Why these three, and why they were not merged

- They are the only plans in `documentation/` whose phases are all done, so they are the "completed planning documents".
- They are **not duplicates of each other**: one plan per component (database, backend, admin website). Merging them would have produced one file of about 3,500 lines and would have risked losing decisions and "as built" notes, so each was moved as it is.
- The rules and decisions inside them are still cited by `CLAUDE.md`, the READMEs and code comments (for example "Part C", "AD6", "O14"). Those citations stay correct because the files keep their names and texts. The links that pointed at the old location were updated (list below).

## What was merged

Three separate lists of corrections owed to the requirements document existed. They are now **collected, with a status for each item, in `PENDING_WORK.md`, section A**:

1. `backend-fixes.md`, section 5 (items 1–19). Kept in place, unchanged, as the original record (one note was added pointing to `PENDING_WORK.md`).
2. `code/frontend/docs/INTEGRATION_ROADMAP.md`, Part H (H1–H9). Not moved (it is in the mobile app's own documentation folder).
3. `database-roadmap.md`, Part A, items 1 and 4 (in this folder).

The outstanding tasks scattered over the roadmaps, the app's `DEFERRED_ISSUES.md` and `DEVICE_CHECKS.md` and the READMEs are likewise collected in `PENDING_WORK.md`.

## What stays in `documentation/` (not archived)

| File | Why |
|---|---|
| `EcoRide x4.docx` | The requirements document. **Not touched** (same file, byte for byte). |
| `backend-fixes.md` | The living record of the owner's decisions F1–F58 (it is still extended). Only a link was updated and one note added. |
| `classDiagram.md` | The class diagram, the current design reference. Not changed (one correction it needs is listed in `PENDING_WORK.md`, A2). |
| `PENDING_WORK.md` | New. Everything still to do. |

The two `~$....docx` files in `documentation/` are Word lock files of documents that no longer exist there. They are not content and were not touched (they can be deleted once Word is closed).

## Links that were updated because the files moved

`CLAUDE.md` (3 places), `README.md` (2), `code/DataBase/README.md`, `code/admin/README.md`, `code/backend/README.md` and `documentation/backend-fixes.md` (1 link). **Not changed on purpose:** `code/admin/package.json` has a `description` text that still says `documentation/admin-roadmap.md`; it is application configuration, and the text is harmless.

## Statements in the archived files that later decisions replaced

The files are historical records, so they were not corrected. When you read them, remember:

| In the archived file | Replaced by |
|---|---|
| `database-roadmap.md` D4: starting electric rate 0.040 JOD/km | 0.025 (F56, 2026-12-17). The real `ecoride` database was changed with the owner's yes. |
| Both roadmaps: SOS (ticket category `sos`, `POST /support/sos`, `admin:sos`, the ticket `location` column, phase B22's SOS part) | Removed everywhere (F57, 2026-12-18). The real `ecoride` database was altered the same day. |
| `backend-roadmap.md` rule 9 and F19: "no git, the GitHub repository is not used" | One repository is used: EcoRide-Entire-Project (2026-12-18). |
| `backend-roadmap.md`: "12 end-to-end flows" | 11 (the SOS flow was removed). |
| `backend-roadmap.md` B21: the chat opens when a request is accepted | It opens when the request is pending (F54, 2026-12-15). |
| `backend-roadmap.md` B15: search returns `rides` and `alternativeTimes` | Also `nearby` (F55, 2026-12-17). |
| `backend-roadmap.md` B19/B11: fares and commission | Minimum fare 0.05 and a commission cap of 20% of the fares earned (F56). |
| Both roadmaps call the schema file `Schema diagram.txt` | `Schema diagram.md`. |
| `admin-roadmap.md` Part C row "Change a setting: nothing today (gap G1)" | Built: `settings:updated` (F58, phase A7). |
