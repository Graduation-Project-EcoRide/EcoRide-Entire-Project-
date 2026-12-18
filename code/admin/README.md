# EcoRide admin website

The staff dashboard of EcoRide (React + TypeScript + Vite). Four roles use it: **Super Admin**, **Support**, **Finance** and **Verification** (FR04). It is a client of the existing backend API (`code/backend`, `/api/v1/admin/...`); it has no server of its own.

- **The plan:** [`documentation/Archive/admin-roadmap.md`](../../documentation/Archive/admin-roadmap.md): the phases, the rules (Part A) and the decisions (Part B). Read it before changing anything here. Progress is in its table at the top.
- **How admin actions reach the mobile app:** roadmap Part C.

## What each role can do

| Role | Pages | What changes on the phone |
|---|---|---|
| Verification | Driver queue (`/verification`), one item (documents viewed with the token, approve, reject with the server's reason codes) | The driver is approved or told why not |
| Finance | Top-ups (proof, approve, reject), Withdrawals (complete, reject, transfer failed), Transactions (ledger with filters, reversal, a banned user's payout) | The wallet balance and the notification |
| Support | Tickets (queue, one ticket: status, merge, resolve, cash decision, no-show / compensation / fare reversals), Users (search, one user: suspend, ban, reinstate), Rides (force-cancel) | Ticket updates; a suspended user is signed out; passengers of a cancelled ride are told |
| Super Admin | Admins (create, deactivate), Settings (8 values), Maintenance broadcasts, Audit log | A setting change reaches every signed-in phone at once (`settings:updated`, F58); a broadcast shows a banner and a push |
| Everyone | Reports (`/reports`): active users, completed rides, carbon reduction; Revenue for Finance and Super Admin only. Each saves as CSV | — |

## Run it (development)

Needs Node 24. The backend must be running on the **test** database (never the real one):

```
cd code/backend
DB_NAME=ecoride_test SCHEDULER_ENABLED=false npm run dev      # PowerShell: $env:DB_NAME="ecoride_test"; $env:SCHEDULER_ENABLED="false"; npm run dev
```

```
cd code/admin
npm install
npm run dev            # http://localhost:5173 (the backend allows this origin in CORS_ORIGINS)
```

The website reads one setting, `VITE_API_BASE_URL` (the backend's origin, default `http://localhost:3000`, no `/api/v1`). Copy `.env.example` to `.env.local` to change it. It is not a secret; never put a key in a `VITE_` variable.

Seed admins on `ecoride_test` (password `Test@1234`): `super` (Super Admin), `support`, `finance`, `verification`. `support_old` is a deactivated admin (it cannot sign in, on purpose).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` / `build` / `preview` | The dev server (port 5173), a production build into `dist/` (typechecks first), and a server for the build (port 4173) |
| `npm run typecheck` | TypeScript, strict (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, ...) |
| `npm run lint` | ESLint with zero warnings allowed: TypeScript rules, React hooks, accessibility (`jsx-a11y`), no `console`, no `any`, no `dangerouslySetInnerHTML` |
| `npm test` | Vitest and Testing Library in jsdom, with the API mocked by MSW (typed from the backend's API description) and an axe accessibility check. The files run one after another (`fileParallelism: false`): starting many workers at once sometimes failed every file with "failed to find the runner" on Windows; about 2 minutes |
| `npm run test:e2e` | Playwright (headless Chromium, at 1280 px and 1024 px wide) against the **real** backend and website. It rebuilds `ecoride_test` with the seed first, then starts the backend on port 3100 and the website on port 5174, so a dev server is not disturbed (but `ecoride_test` is reset, like `npm test` in `code/backend`). `HEADED=1 npm run test:e2e` opens a visible browser to watch. The HTML report is in `playwright-report/`. **The backend allows 20 sign-ins per 15 minutes per address**, so the setup signs each seed admin in once and keeps the tokens (`e2e/.auth/`, git-ignored), and only the tests of the sign-in itself really sign in (in the 1280 px project only, about 16 sign-ins per run): add a real sign-in to a test only when the sign-in is what it tests |
| `npm run check:bundle` | After a build: fails if `dist/` holds a token, a key, the seed password or a source map; prints the sizes |
| `npm run api:sync` | Regenerates `src/api/generated/schema.d.ts` from `code/backend/docs/openapi.yaml`. Run it after every backend API change |
| `npm run api:check` | Fails if that file is behind the backend (run before a commit that follows a backend change) |

Before a phase is called done: `typecheck`, `lint`, `test`, `test:e2e` and `api:check` all pass, and the phase's pages were opened in a browser at both widths.

## Deploy (production)

The website is static files; nothing runs on the server except Nginx. It goes on the Oracle VM beside the backend, on its own host name,
over HTTPS only (NFR03).

1. **Build for the backend's address.** `VITE_API_BASE_URL` is read when the site is **built** (not when it is served): `VITE_API_BASE_URL=https://api.example.org npm run build`. It is not a secret. Never put a key in a `VITE_` variable.
2. **Check the build.** `npm run check:bundle` fails if the files in `dist/` hold a token, a private key, an API key, the seed password or a source map, and prints the sizes. `npm run preview` serves the build on port 4173 **with the production security headers**, for a look.
3. **Copy `dist/`** to `/var/www/ecoride-admin` on the server (keep the previous folder until the new one works: rolling back is moving it back).
4. **Nginx.** `deploy/nginx.conf` is the server block (HTTP goes to HTTPS, every address the router knows is answered by `index.html`, the hashed files in `assets/` are cached for a year, `index.html` never). `deploy/security-headers.conf` goes to `/etc/nginx/snippets/ecoride-admin-headers.conf` with the two placeholders replaced by the backend's origin (`https://...` and `wss://...`). Replace `ADMIN_HOST` and set up the certificate (certbot or the host's own).
5. **The backend** needs the website's origin in `CORS_ORIGINS` (comma separated, no trailing slash), for example `CORS_ORIGINS=https://admin.example.org`, then a restart. The browser connects to the API and to its Socket.io directly (they are on another host name), so nothing is proxied.
6. **Check it.** Open the site, sign in as each role, and look at the browser console: there must be no Content-Security-Policy message. `npm run test:e2e` does this check against the production build and the same headers (`e2e/csp.spec.ts`).

The policy allows scripts only from the site itself (no inline script, no eval), connections only to the site and the API, no framing of the site. Styles may be inline because Mantine writes its styles into the page. A change of the policy is made in `deploy/securityHeaders.ts` and `deploy/security-headers.conf` together (a test compares them).

**Size.** The first page loads one main file (about 810 kB, 250 kB gzipped) and the stylesheet; every module loads its own small file when it is first opened. The charts library (about 470 kB, 130 kB gzipped) comes only with the Reports page.

## Layout

```
src/api/        the typed client (client.ts), the error texts (errors.ts), the query client, generated/ (never edited)
src/app/        the layout (Shell), the router, the modules of each role (modules.ts), useCurrentAdmin
src/components/ building blocks used by more than one feature: loading, empty and error states; AppModal (the one dialog:
                named close button, no second banner); ConfirmDialog (the confirmation every state-changing action uses,
                with an optional required reason, progress, the server's refusal inside the dialog); ActionButton (a button
                and its ConfirmDialog; refreshes after the action and after a refusal); FileViewer (a protected file fetched
                with the token, shown from an object URL); LedgerTable (wallet rows in words); Pager (Previous / Next)
src/features/   one folder per feature: its pages, components, hooks and query keys.
                auth/ is the sign-in page, the session (AuthProvider: restore after a refresh, expiry timer, 401 handling,
                change password, log out everywhere), the account panel and the route guards (RequireAuth, RequireModule)
src/pages/      the pages that belong to no feature (home, not found, no access)
deploy/         the production security headers (securityHeaders.ts, the one source), the Nginx server block and header snippet, and the tests that keep them equal
src/lib/        helpers with no UI (money, Jordan time and dates, category labels, useNow)
src/i18n/en.ts  every text the admin sees (English only; one file so another language can be added)
src/theme.ts    the only place where colours are written
src/test/       test setup: the MSW server, typed API mocks, the axe helper, render helper
e2e/            Playwright tests and the setup that starts the stack
scripts/        api-sync.mjs, check-bundle.mjs
```

## The rules in short (full text: roadmap Part A)

- The server decides. The website hides what a role cannot use but never relies on that. Every refusal shows the server's reason as a readable text (`src/api/errors.ts`, one text for every backend error code, checked by a test).
- Money is a string and is never parsed. Every time is shown in Jordan time (`Asia/Amman`).
- Server data lives in TanStack Query only. Real-time events invalidate queries; they never carry the data a screen shows.
- Every screen has loading, empty, error and data states. Every action that changes something asks for confirmation and, where the backend requires one, a reason.
- The admin token is kept in memory and `sessionStorage` only, never in a URL or `localStorage`. No third-party scripts, no HTML from data.
- Accessible by default (WCAG 2.2 AA): labels, keyboard, visible focus, no colour-only meaning. Component tests run axe in jsdom; the end-to-end tests run axe in a real browser, where colour contrast is measured. The dashboard respects the system's "reduce motion" setting.

## Versions

Every dependency is pinned exactly. Three are deliberately one major version behind the newest, because the tool that depends on them does not support the newer one yet: **TypeScript 6.0.3** (typescript-eslint supports it up to 6.0, TypeScript 7 is out), **ESLint 9.39.5** (eslint-plugin-jsx-a11y supports it up to 9, ESLint 10 is out) and **jsdom 29.1.0** (jsdom 31 needs Node 24.15 and this machine has 24.14.1). Move each one up when its tool allows it.
