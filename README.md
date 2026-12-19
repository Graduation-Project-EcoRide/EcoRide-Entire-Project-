# EcoRide

EcoRide is an eco-friendly ride-sharing platform for Jordan (electric and hybrid vehicles only). It is a university graduation project.

| Part | Folder | Stack |
|---|---|---|
| Backend API (REST + Socket.io + scheduled jobs) | [`code/backend`](code/backend) | Node.js 24, Express 5, MySQL 8 |
| Database (schema, seed data, checks) | [`code/DataBase`](code/DataBase) | MySQL 8.0 |
| Mobile app (iOS and Android) | [`code/frontend`](code/frontend) | Expo / React Native, TypeScript |
| Admin website (Verification, Finance, Support, Super Admin) | [`code/admin`](code/admin) | React, Vite, TypeScript |
| Map services (routes, addresses) | [`docker-compose.yml`](docker-compose.yml) | OSRM and Nominatim in Docker |
| Requirements, design and plans | [`documentation`](documentation) | Markdown, Word |

## What you need to install

| Tool | Version | Used for |
|---|---|---|
| [Node.js](https://nodejs.org) | 24 (LTS) | backend and mobile app |
| [MySQL Server](https://dev.mysql.com/downloads/mysql/) | 8.0 (8.4 also works) | the database |
| [Docker Desktop](https://www.docker.com/products/docker-desktop/) | recent | the OSRM and Nominatim map containers |
| [Git](https://git-scm.com) | any | cloning |
| A Firebase project (optional) | | not needed: the project sends no push notifications (decision F59); the server starts without it |
| [Expo Go](https://expo.dev/go) on a phone, or an Android emulator / iOS simulator | for Expo SDK 58 | running the mobile app (an Expo Go for another SDK refuses the project) |
| [k6](https://k6.io) | optional | the load test only |

## Setup, step by step

### 1. Get the code

```bash
git clone https://github.com/Graduation-Project-EcoRide/EcoRide-Entire-Project-.git
cd EcoRide-Entire-Project-
```

### 2. Configure `.env`

```bash
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
```

Open `.env` (in the project root) and fill in the empty values:

- `DB_USER` / `DB_PASSWORD`: your MySQL `root` account. `DB_APP_PASSWORD`: choose a password for the `ecoride_app` account that the setup script creates.
- `MYSQL_BIN`: the full path of your `mysql` client (the example is the Windows default).
- `JWT_USER_SECRET` and `JWT_ADMIN_SECRET`: two different random strings, at least 32 characters each. For example: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
- `FIREBASE_SERVICE_ACCOUNT_PATH` (optional, leave it empty): path of a Firebase service-account JSON (see step 5).
- `OTP_TRANSPORT=console` prints one-time codes in the server log (development).

`.env` and the Firebase key are git-ignored. Never commit them.

### 3. Database (MySQL)

Make sure MySQL 8 is running, then:

```bash
cd code/backend
npm install
node scripts/create-app-user.js           # once: creates ecoride_test and the ecoride_app account
npm run db:reset -- ecoride_test --seed   # schema + test data (every seed password is Test@1234)
npm run db:checks -- ecoride_test         # consistency checks: all must pass
```

For the real `ecoride` database (the one `npm start` uses) run `npm run db:reset -- ecoride --seed --confirm-drop`. This **drops and recreates** it. More in [`code/DataBase/README.md`](code/DataBase/README.md).

### 4. Map services (Docker)

The backend needs OSRM (routes) and Nominatim (address search) for Jordan. Start Docker Desktop first, then from the project root:

```bash
# One-time: download Jordan's map data (about 30 MB) and prepare it for OSRM (under a minute)
mkdir maps
curl -L -o maps/jordan-latest.osm.pbf https://download.geofabrik.de/asia/jordan-latest.osm.pbf
#   Windows PowerShell: write curl.exe instead of curl (plain curl there is a different command)
docker compose --profile setup run --rm osrm-prepare

# Start both services (Nominatim downloads and imports Jordan on its first start: wait several minutes)
docker compose up -d jordan-osrm jordan-nominatim
```

Check them from `code/backend` with `npm run smoke:maps`. Next time just `docker compose up -d jordan-osrm jordan-nominatim` (or `docker start jordan-osrm jordan-nominatim`). The compose file creates the containers with the names and ports the backend expects (`OSRM_URL=http://localhost:5000`, `NOMINATIM_URL=http://localhost:8080`).

### 5. Firebase (optional, skip it)

The delivered project has no push notifications (decision F59, 2026-12-19): the app shows its notifications while it is open. Skip this step. Only if push is wanted later: in the [Firebase console](https://console.firebase.google.com) create a project, open **Project settings → Service accounts → Generate new private key**, save the JSON file as `firebase-service-account.json` in the project root (it is git-ignored) and put its path in `FIREBASE_SERVICE_ACCOUNT_PATH`. Check it with `npm run smoke:fcm` in `code/backend`.

### 6. Run the backend

```bash
cd code/backend
npm run dev          # development, auto-restart. Use `npm start` for a plain run
npm test             # the full test suite (uses ecoride_test only)
```

The API is on port 3000 under `/api/v1`; the interactive documentation is at <http://localhost:3000/api/docs>. To try the app without touching the real database, start the server on the test database: `DB_NAME=ecoride_test SCHEDULER_ENABLED=false npm run dev` (Windows PowerShell: `$env:DB_NAME="ecoride_test"; $env:SCHEDULER_ENABLED="false"; npm run dev`).

### 7. Run the mobile app

```bash
cd code/frontend
npm install
```

Create `code/frontend/.env.local` with the backend's address (no `/api/v1`):

```
# Android emulator
EXPO_PUBLIC_API_BASE_URL=http://10.0.2.2:3000
# or a real phone on the same Wi-Fi: http://<your computer's LAN IP>:3000
```

```bash
npm start            # scan the QR code with Expo Go
```

Sign in with a seed account, for example `0791000003` (passenger) or `0791000001` (driver), password `Test@1234`. One-time codes (OTP) appear in the backend terminal as `[OTP] +9627XXXXXXXX register 12345`. Details and the test commands: [`code/frontend/README.md`](code/frontend/README.md).

### 8. Run the admin website

With the backend running (step 6):

```bash
cd code/admin
npm install
npm run dev          # http://localhost:5173
```

Sign in with a seed admin, for example `super`, `support`, `finance` or `verification`, password `Test@1234` (seed data of `ecoride_test`). Details, the tests and how to deploy it: [`code/admin/README.md`](code/admin/README.md).

## Documentation

- Backend: [`code/backend/README.md`](code/backend/README.md), the OpenAPI file [`code/backend/docs/openapi.yaml`](code/backend/docs/openapi.yaml) and the Socket.io events [`code/backend/docs/socket-events.md`](code/backend/docs/socket-events.md).
- Database: [`code/DataBase/README.md`](code/DataBase/README.md) and the [ERD](code/DataBase/Schema%20diagram.md).
- Plans and decisions: [`documentation/`](documentation). What is still to do: [`documentation/PENDING_WORK.md`](documentation/PENDING_WORK.md). Finished plans: [`documentation/Archive/`](documentation/Archive).
- Mobile app: [`code/frontend/docs`](code/frontend/docs).
- Admin website: [`code/admin/README.md`](code/admin/README.md) and its plan [`documentation/Archive/admin-roadmap.md`](documentation/Archive/admin-roadmap.md).

## Troubleshooting

- **The server will not start:** it needs both map URLs and both JWT secrets in `.env`.
- **`npm run smoke:maps` fails:** Docker Desktop is not running, or Nominatim is still importing. Check with `docker logs jordan-nominatim`.
- **Tests fail after an interrupted run:** `npm run db:reset -- ecoride_test --seed`.
- **The phone cannot reach the backend:** same Wi-Fi, correct LAN IP in `.env.local`, the Wi-Fi set to a **Private** network in Windows, and Windows Firewall must allow inbound TCP 3000 (the backend) and 8081 (Metro). After changing `.env.local`, restart Metro with `npx expo start --clear`.
- **The server exits with `Invalid environment variables` or `Missing environment variables`:** the message names the `.env` keys to fill in.
