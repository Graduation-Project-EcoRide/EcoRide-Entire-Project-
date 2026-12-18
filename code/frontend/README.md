# EcoRide (mobile app)

Expo / React Native app of the EcoRide carpooling service, connected to the EcoRide backend (`code/backend`): sign-up and sign-in, the account, the wallet (CliQ top-up, withdrawal), the driver application, places and the map, offering and finding rides, the booking handshake, chat, the live trip (GPS), payment and ratings, the history, trip sharing and support requests. Every screen reads the server; no sample data is left. How it was connected, phase by phase: [docs/INTEGRATION_ROADMAP.md](docs/INTEGRATION_ROADMAP.md).

**Platforms: iOS and Android only. Web is not supported** (the spec is a mobile app; the admin dashboard is a separate project). English and Arabic (right to left) are both supported.

## Run it

**First time on a computer?** Follow the setup steps in the root `README.md` of the project (MySQL, the OSRM and Nominatim containers in Docker, `.env` and the Firebase key, the backend). The short version below assumes all of that already runs.

Requirements: Node.js and npm. To see the app on a phone, install **Expo Go** (App Store or Google Play) and be on the same network as the computer.

```
npm install
npm start          # shows a QR code: scan it with Expo Go (iOS: the Camera app)
npm run android    # or: npm run ios   (needs an emulator or simulator)
```

## Check it

| Command | What it does |
|---|---|
| `npm run typecheck` | TypeScript, strict (`tsc --noEmit`) |
| `npm run lint` | ESLint (Expo's rules, plus no `console`) on `App.tsx` and `src`. Must exit 0 |
| `npm run test:smoke` | The Jest suite: drives the real app through its UI, in English and Arabic, against a mock backend (`__tests__/mockApi.ts`). about 860 tests, plus 13 manual items listed as `todo` |
| `npm run test:live` | The app's API layer against the real backend (`live/`): starts the backend's end-to-end stack on `ecoride_test`. Needs MySQL and `code/backend`. `live/journeys.test.ts` runs the main flows end to end |
| `npm run api:sync` | Regenerates `src/api/generated/schema.d.ts` and the notification texts from the backend (after a backend API change) |
| `npm run api:check` | Fails if the generated files are behind the backend (run before a commit that follows a backend change) |
| `npm run test:parity` | Only the UI parity test (see below) |
| `npm run perf` | Performance measurements and budget tests (`perf/`) |
| `npx expo export --platform android --output-dir <dir>` | Builds the Android bundle; `node perf/export-size.cjs <dir>` prints its exact size |

Before a change is considered done: `npm run typecheck`, `npm run lint` and `npm run test:smoke` all pass (and `npm run test:live` for a change to `src/api`). GitHub Actions (`.github/workflows/ci.yml`) runs typecheck, lint, smoke and perf on every push; the live tests need MySQL and stay local. For a cold run use `npx jest --clearCache` first. On a low-memory machine keep Jest at 2 workers (already set in `package.json`).

**The UI parity golden** (`__tests__/smoke/L_ui_parity.golden.json`) holds a hash of the rendered element tree of 42 screens in both languages. It never changes silently: a refactor that must not change the UI fails this test. To change it on purpose, run `npm run test:parity:update`, list exactly which screens changed, and get the owner's approval first.

## Where things are

- [docs/INTEGRATION_ROADMAP.md](docs/INTEGRATION_ROADMAP.md): the frontend-to-backend integration, phase by phase (progress, rules, decisions, changes for the requirements document).
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the app is built (providers, state, navigation and every screen transition, bilingual layout, theme and role colours, tests).
- [docs/Archive/DRIVER_UI_PLAN.md](docs/Archive/DRIVER_UI_PLAN.md) and [docs/Archive/PASSENGER_UI_PLAN.md](docs/Archive/PASSENGER_UI_PLAN.md): the redesign of the driver's and then the passenger's screens (the four tabs, Home, the steps on the map, Messages, Activity), with the reasons.
- [docs/DEFERRED_ISSUES.md](docs/DEFERRED_ISSUES.md): every issue found and not fixed, with a target.
- [docs/SMOKE_TEST_CHECKLIST.md](docs/SMOKE_TEST_CHECKLIST.md): the manual checklist that the smoke tests mirror, section by section.
- [docs/DEVICE_CHECKS.md](docs/DEVICE_CHECKS.md): what only a phone or an emulator can check (layout, keyboards, Back, screen readers, speed).
- [docs/REFACTORING_HISTORY.md](docs/REFACTORING_HISTORY.md): the refactoring before the integration: measured results, decisions, performance, security, the merge with `main`.
- [CLAUDE.md](CLAUDE.md): working rules for the code assistant (also a compact map of the code).

## Backend

The server is `code/backend` (Node.js, REST under `/api/v1`). To run the app against it on your computer:

1. Start the backend on the **test** database (never the real one for trying things out): in `code/backend`, `DB_NAME=ecoride_test SCHEDULER_ENABLED=false npm run dev` in Git Bash, or `$env:DB_NAME = "ecoride_test"; $env:SCHEDULER_ENABLED = "false"; npm run dev` in PowerShell (leave out `SCHEDULER_ENABLED=false` to run the timed jobs too). One-time codes are printed in that terminal (`[OTP] +9627XXXXXXXX register 12345`).
2. Create `code/frontend/.env.local` (git-ignored) with the server's **origin**, without `/api/v1`:
   - Android emulator: `EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3000`
   - a phone on the same Wi-Fi: `EXPO_PUBLIC_API_BASE_URL=http://<your computer's LAN IP>:3000` (Windows Firewall must allow inbound TCP 3000 on Private networks)
3. `npm start`, then open the app in Expo Go.

The map tiles come through the backend (`/api/v1/geo/tiles/...`, its tile proxy), so the map needs only the backend. Place search and routes need the backend's OSRM and Nominatim containers (how to create them the first time: the root `README.md`, step 4, and `docker-compose.yml`). In Expo Go the driver's position is sent only while the app is open; background tracking and push notifications need a development build (`npx expo run:android`; push also needs the Firebase file, integration Phase 13).

**Production:** the app must talk to the server over `https://` (NFR03); `http://` is for development on the local network only.

Seed accounts (`code/DataBase/seed.sql`): for example `0791000003` (passenger) or `0791000001` (driver), password `Test@1234`. How the app talks to the server: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); security: [docs/REFACTORING_HISTORY.md](docs/REFACTORING_HISTORY.md).
