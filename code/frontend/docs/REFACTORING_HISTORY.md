# Refactoring history (before the backend integration)

What the refactoring of the original one-file app changed, why, and with what evidence. It ran on the branch `performance-refactoring` in its own Phases 0 to 6 (not the integration phases of [INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md)). Several former files are joined here; their sections follow in this order: summary, defense notes, the Phase 1 report, performance, security, and the merge with `main`.

## Refactoring summary (Phases 1 to 6)

The work ran on the branch `performance-refactoring` in strict phases: analyze and plan, wait for approval, implement, run the checks, report. Rules that held throughout: no UI or behavior change unless approved, no business-logic change, no new dependency without approval, tests first (a new test must fail on the old code), and **the UI parity golden never changes silently**. Every commit passes on its own from a cold Jest cache.

### Before and after (measured)

Compared from the repository: `main` (`3d3f36f`) against this branch. Counts come from `git show` on each side, not from memory.

| | `main` | This branch |
|---|---|---|
| Source files (`App.tsx` and `src/`) | 6 | 48 |
| `App.tsx` | 2,332 lines | 19 lines (it only composes the providers) |
| Largest source file | `App.tsx`, 2,332 lines | `src/components/primitives.tsx`, 381 lines |
| Source lines in total | 2,859 | 4,375 (more lines: the code is split into files, typed and commented) |
| Hard-coded color literals outside the theme | 74 hex and 3 `rgba` | 0 (named tokens in `src/theme.ts`, enforced by a test) |
| Automated tests | none | 20 suites, 440 tests passing, 13 manual items listed as `todo` |
| UI parity golden | none | 25 screens in 2 languages (50 entries) |
| TypeScript | `strict` only | `strict` plus `noUncheckedIndexedAccess`, `noUnusedLocals`, `noUnusedParameters`, `exactOptionalPropertyTypes`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noImplicitOverride`, `allowUnreachableCode: false` |
| Linting | none | ESLint with the shared Expo config, exit 0 |
| Android export | 5.83 MB (baseline measured at the start of Phase 4) | 2.00 MB |
| `npm audit` | 23 findings, 1 critical | 20 findings, 0 critical, none shipped in the app |
| Recorded issues | n/a | 31 (`docs/DEFERRED_ISSUES.md`): 23 closed, 8 open with a target |
| Commits ahead of `main` | n/a | 65 |

Commits by phase (from the commit titles): Phase 1: 1, Phase 2: 32, Phase 3: 12, Phase 4: 5, Phase 5: 8, plus 7 for setup, test harness and instructions.

### Phase 1: bugs found by reading the code

Ten defects fixed in the single-file app (details in [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md)): Back from the reset flow opened the Home screen, the demo notice vanished on navigation, the language toggle was missing on Login, the chat limit was off by one, logout did not reset state, the chat seed messages were inconsistent, the Android hardware Back was not handled, the tab-bar logic was redundant, `Field` spread props badly, and some inputs were uncontrolled.

### Phase 2: structure (no visible change)

`App.tsx` was split without changing what is drawn. The check was the **UI parity golden**: a hash of the rendered tree of 25 screens in English and Arabic, written before the components and screens were moved out of `App.tsx` (Phase 2C) and compared after every move.

- State moved above the screens into typed contexts (`LocaleContext`, `SessionContext`, `AppStateContext`, `NavigationContext`), so typed drafts survive navigation and logout resets them (the logout reset is typed so TypeScript fails if a value has no setter).
- A route table (`src/navigation/routes.ts`) replaced scattered navigation rules; [ARCHITECTURE.md](ARCHITECTURE.md) is generated from it and from the navigation calls.
- Screens became one component per file, grouped by who uses them; the auth flow became a container with four views; shared components, hooks, validators, constants and fixtures were separated.
- The Android hardware Back handler subscribes once (it used to re-subscribe on every render).
- Right-to-left layout bugs were found, fixed and checked on an iPhone.
- Tests: a Jest suite that drives the real app through its UI only (sections A to P at this stage).

### Phase 3: runtime bugs and validation

Twelve commits. Behavior changes were each approved and each updated the golden only for the screens named in advance.

- New passwords (sign-up and reset) follow one strong rule (12+ characters with lower case, upper case, a digit and a symbol); login stays at 6+ and rejects an all-space password.
- Top-up needs a valid positive amount; seats must be a whole number of 1 or more; the documents counter counts distinct documents.
- Vehicle-type pills carry radio roles and states; the logout dialog hides the screen behind it from screen readers; the driver's Home tab is highlighted on Requests.
- Change password from Security now keeps the user signed in and returns to Security; Login no longer takes its display name from the Sign-up draft; the Login driver branch is kept and pinned by tests (spec UC-ER-02).
- Spec gaps found along the way (driver application fields, CliQ top-up reference, last-used mode) were recorded as deferred items for the backend integration, not built.

### Phase 4: performance (measured first)

A measurement harness (`perf/`, `npm run perf`) counts renders exactly (a minimal React DevTools hook over the real app) and measures sizes exactly; durations are relative (V8 and the test renderer, not Hermes). Details and the corrected method are in [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md).

- **Icons:** importing `Ionicons` from its own entry instead of the package index dropped 18 unused icon font files: the Android export went from 5.83 MB to 2.00 MB (fonts 19 files and 3.89 MB down to 1 file and 0.37 MB; the JS bundle 1.94 MB to 1.62 MB).
- **Typing no longer re-renders the shell:** two small contexts for the shell and navigation. Components re-rendered per keystroke fell on average from 78 to 55 (the pickup field from 91 to 42), and the share of render time outside the typed screen from 14-59% to 2-10%.
- **Chat:** memoized bubbles and list; renders per keystroke stay at 8 whatever the message count, and the render time at 200 messages fell from 9.6 ms to 0.22 ms.
- **Measured and not done:** memoizing the navigation value and leaf components (not justified), reducing the mount cost of the heaviest screens (needs fewer elements, which changes the golden; kept as a device check), and splitting `AppStateProvider` (DI-25, closed as not justified).

### Phase 5: security and code quality

- `npm audit`: the one critical finding (`cross-spawn`) and two smaller ones fixed inside their declared version ranges; the 20 that remain are `minimatch`, `glob` and Jest tooling whose fix is a major version their parents don't accept. **None is in the app bundle** (checked from a source map). See [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md).
- Data handling reviewed: nothing is stored, logged or sent; a backend-readiness checklist (HTTPS, JWT in secure storage) is written down.
- Strict TypeScript flags on (19 index-access fixes, 25 unused `import React` removed), `Txt` style typed.
- 34 color literals became theme tokens with the same values; the golden stayed byte-identical.
- ESLint with the Expo config (dev dependencies only), LF line endings pinned (`.gitattributes`, `.editorconfig`), 8 internal symbols un-exported, password fields tell the OS what they are (the one approved golden update: 6 entries).

### Phase 6: release preparation

- `expo` updated to `~58.1.0` (`expo-doctor` 20 of 20; the same 20 audit findings; the export grew by 287 bytes).
- Web is not supported: the script was removed and the README says so.
- These documents, a merge plan with `main` ([REFACTORING_HISTORY.md](REFACTORING_HISTORY.md)) and the combined device checklist ([DEVICE_CHECKS.md](DEVICE_CHECKS.md)).
- The manual device pass (iPhone, and a teammate's Android phone) is the last open step. D7 (installed size on a build) is recorded as "not measured on a build"; the export size is the proxy.

### What stays open

Eight items, each with a target in [DEFERRED_ISSUES.md](DEFERRED_ISSUES.md): the Android device run (DI-20, closes with the device pass); three spec gaps for the backend integration (driver application fields DI-27, CliQ top-up reference DI-28, last-used mode DI-29); `"types": ["node"]` (DI-30, backend integration); the two `eslint-disable` lines (DI-31); unlocalized fixtures (DI-07) and the static greeting (DI-13), both backlog.

### How it was verified

- Every task: typecheck, lint (from Phase 5), Android export and size, the full Jest suite, the golden hash and the perf budgets.
- Every commit alone from a cleared Jest cache with 2 workers, before it was made.
- Every golden change listed the exact screens and languages, with an element-level before and after diff, and was approved before it was written.

## Defense notes

One page of the questions most likely to be asked, with the short answer and where the evidence is. Numbers are measured; see [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md).

### What was the problem, and what was done?

The app worked but lived in one 2,332-line `App.tsx` with no tests, 74 hard-coded colors, a 5.83 MB Android export, and a list of runtime bugs. The refactoring made it safe to change (structure, typed state, tests), then fixed the bugs, measured and improved performance, hardened quality and security, and prepared the release. It changed no screen's look except where a change was approved one by one.

### How do you know nothing broke?

- A **UI parity golden**: a hash of the rendered element tree of 25 screens in English and Arabic. It was written before the screens were moved and compared after every move. When a change had to alter the UI, the exact screens and languages were listed with an element-level diff and approved first (Phase 3: 4 screens; Phase 5: login, sign-up and reset, only two input props).
- A **smoke suite** that drives the real app through its UI (visible text, labels, roles) in both languages, so it survives file moves: 440 tests passing.
- Every commit was verified alone from a cleared cache before it was made.

### Why no navigation library?

The app has 25 screens, one stack and one tab bar. A route table plus one 153-line provider covers every transition, and [ARCHITECTURE.md](ARCHITECTURE.md) documents all of them. A library would add a dependency and a new way for the golden and the Back behavior to change, for no feature the app uses.

### Why contexts and not a state library?

State is a set of drafts that must survive leaving a screen. Four small contexts are enough. The one real cost (typing re-rendering everything) was **measured first** and fixed with two small contexts for the shell and navigation: components re-rendered per keystroke fell from 78 to 55 on average, and the share outside the typed screen from 14-59% to 2-10%. Splitting `AppStateProvider` further was measured and judged not justified (DI-25).

### What was the biggest performance win, and how was it measured?

Importing the icons from their own entry: the Android export fell from 5.83 MB to 2.00 MB (19 font files to 1). It is an exact byte count. Render counts are exact too (a React DevTools hook over the real app). Durations are only relative, because the test renderer is not Hermes on a phone, so the on-device measurements (D1 to D9) are a separate, documented checklist.

### What did you decide not to do, and why?

- **Merge the near-duplicate colors**: it would change pixels. The 31 one-off colors became tokens with their exact values; merging is a design decision.
- **Run `npm audit fix --force`**: it proposes an Expo SDK downgrade. The one critical finding was fixed inside its version range instead; the remaining 20 are test and build tooling, not in the bundle.
- **Build the backend integration**: no contract exists. `ecoRideApi.ts` is the boundary, and [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md) lists what it must do (HTTPS, JWT in secure storage).
- **Support web**: the spec is a mobile app; the admin dashboard is a separate project.
- **Reduce the mount cost of the heaviest screens**: it needs fewer elements, which changes the golden; kept as a device check (D9).

### What are the known gaps against the spec?

Recorded, not built: the driver application is smaller than the spec (DI-27), top-up has no CliQ reference or transfer time (DI-28, FR03), and login does not remember the last-used mode across sessions (DI-29, UC-ER-02: it needs storage or a backend). Each has a target in [DEFERRED_ISSUES.md](DEFERRED_ISSUES.md).

### What about security?

Nothing is stored, logged or sent: no storage API, no `console`, no network call. Passwords live in memory only, are masked, and are cleared at logout; new passwords must be 12+ characters with four character classes. The password fields tell the OS password manager what they are. All of this is in [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md), with the backend checklist (NFR03: HTTPS).

### What is left?

The manual device pass on an iPhone and a teammate's Android phone ([DEVICE_CHECKS.md](DEVICE_CHECKS.md)), then the merge with `main` ([REFACTORING_HISTORY.md](REFACTORING_HISTORY.md)). Jest cannot judge layout, keyboards, hardware Back, screen readers or startup time, which is why those checks are manual.

## Phase 1 Refactoring Report

Branch: `performance-refactoring` (`main` was not touched). Nothing is committed; the changes are in the working tree.

### Modified files

| File | Change |
|---|---|
| `App.tsx` | Bug fixes 1–8 and 10 (below) |
| `src/components.tsx` | `Field` fix (item 9) |
| `REFACTORING_HISTORY.md` | This report (new) |

No dependency, `package.json`, `app.json`, `ecoRideApi.ts` or fixture changes. `App.tsx` was not split.

### Bugs fixed

#### 1. Auth Back navigation
- **Problem:** `back()` fell back to `home` when `history` was empty. After the forgot-password OTP step the history is cleared, so Back on the reset screen opened Home for a user who never logged in.
- **Fix:** with an empty history, an auth screen (`login`, `signup`, `otp`, `forgot`) now goes to `login` and resets the reset-flow state. Popping off `forgot` also clears `resetStage`, `newPassword` and `confirmPassword`. New module constant `authScreens`.

#### 2. Disappearing demo notice
- **Problem:** `previewAction()` set the notice and then `go("booking")` cleared it.
- **Fix:** `go(next, nextNotice = "")` takes an optional notice. Ride detail now calls `go("booking", demoOnly(...))`. Callers that pass no notice behave exactly as before.

#### 3. Language switch on login
- **Problem:** the toggle was rendered only when `screen !== "login"`.
- **Fix:** it is rendered on every auth screen, with `accessibilityRole="button"` added. It uses the existing `authLanguage` style, so there is no design change.

#### 4. Chat character limit
- **Problem:** the input allowed 1001 characters (`slice(0, 1001)`, `maxLength={1001}`), but sending rejected anything over 1000.
- **Fix:** one constant, `CHAT_MAX_LENGTH = 1000`, is used by the input, `maxLength` and `sendChat`. The `x/1000` counter can no longer exceed 1000.

#### 5. Logout state reset and credential handling
- Logout now also resets `newPassword`, `otpPurpose`, `resetStage`, `email`, `vehicleMake`, `vehicleYear`, `departure` and `selectedRide`. Language (`rtl`) is still deliberately kept.
- `password` is cleared after a successful login and after a successful signup OTP. `otp` is cleared after signup.
- The reset-password form used the same `password` state as login, so the login field was pre-filled with the new password. It now uses a separate `newPassword`, cleared on save, on Back and on logout.
- The redundant `setNotice("")` immediately before `setNotice(demoOnly(...))` in `login()` was replaced by the password clear.

#### 6. Inconsistent chat seed messages
- The initial state used `’` and the logout reset used `'`. Both now use one shared `initialChatMessages` constant (curly apostrophe, the original on-screen text).

#### 7. Android hardware Back
- A `BackHandler` listener, registered in a `useEffect` with cleanup:
  1. closes the logout dialog if it is open;
  2. returns `false` on `login`, so the OS default (exit) applies;
  3. otherwise calls the same `back()` for auth sub-screens and any screen that shows the header back arrow;
  4. returns `false` on root screens (home, rides, map, settings, driver home, requests).
- It re-subscribes on every render so it always sees current state. The cost is negligible, though it also re-subscribes once per second on the OTP screen.

#### 8. Redundant BottomTabs logic
- Removed `activeTarget = cond ? current : current` and compare `current` directly. No behavior change.

#### 9. `Field` style and prop spreading (`src/components.tsx`)
- A caller's `style` prop used to replace the component's entire style array because `{...props}` came last. `style` is now destructured and appended to the array, so it merges. The props spread now comes before `multiline` and `style`, so those two cannot be overridden by accident. Callers can still override `accessibilityLabel`, `placeholderTextColor` and `textAlign`.
- No existing caller passes `style`, so there is no visible change today.

#### 10. Uncontrolled inputs
- These were uncontrolled and lost their text on navigation. They are now controlled and reset on logout: profile email, vehicle make/model, vehicle year (driver application) and departure (create ride).

### Tests executed and actual results

| Check | Result |
|---|---|
| `npm run typecheck` (run after the changes and again after the final fix) | Passed, exit 0, no output |
| `npx expo export --platform android` (Metro bundle to a scratch folder, nothing written to the project) | Passed, exit 0; produced one Android Hermes bundle |
| `git diff` review | Done; found and fixed one cosmetic slip (a missing space in `type TabTarget =`), then re-ran typecheck |

**Not tested:** no app was launched on a device, emulator or web, and the project has no unit-test runner (and I was told not to install dependencies). So the behavior changes were verified only by type checking, a successful bundle and reading the diff. Specifically unverified at runtime:
- the Back-navigation flows,
- the Android hardware Back handler,
- the notice appearing on the booking screen,
- the language toggle on login.

### Changes to existing behavior

- Back on auth screens now ends at Login, never Home.
- Booking screen now shows the demo notice that was previously lost.
- Login screen now has a language toggle.
- Chat input stops at 1000 characters (it used to accept 1001).
- After login or signup the password field is empty if the user returns to the login screen.
- After a password reset the login password field is no longer pre-filled.
- Entered email, vehicle and departure text now persists while navigating inside a session.
- Android Back navigates in-app instead of closing the app, except on root screens and login.

### Remaining issues (not touched, per Phase 1 scope)

- RTL double flip: `direction: "rtl"` plus manual `row-reverse` inside `PageScroll` and the auth `ScrollView`. Still unverified on a device (audit bug 11).
- **Change Password from Security** still routes through the forgot flow and ends at Login without a real logout. Its state is no longer polluted, but the flow itself is unchanged.
- No auth guard: "logged in" is still just the screen name.
- Unlocalized fixture strings and 33 `Txt` usages without `rtl`.
- Logout dialog is still an absolute `View`, not a `Modal`.
- The `Back` header on the driver `requests` screen does not highlight a tab.
- Inconsistent password rules (6 characters for signup versus 12 for reset).
- Dependency items: `expo` 58.0.25 versus the expected ~58.1.0, `npm run web` missing dependencies, `expo-font` usage. The Android bundle also includes all vector-icon fonts.
- Architecture items (single-file `App.tsx`, 37 `useState`s, duplicated map and card markup, 61 hardcoded hex colors) are Phase 2 or later.

### Git diff summary

`git diff --stat` (tracked files): 2 files changed, 92 insertions(+), 39 deletions(-).

```
App.tsx            | 127 +++++++++++++++++++++++++++++++++++++----------------
src/components.tsx |   4 +-
```

Git warns that LF will be replaced by CRLF on these two files; that is a line-ending warning, not a content change. The `REFACTORING_HISTORY.md` file is untracked and not in the stat.

Stopped after Phase 1. Waiting for your approval before Phase 2.

## Performance (Phase 4)

How the app was measured, what it measured, and what was changed because of it. Nothing here is a claim about speed on a phone: that needs a device (see [DEVICE_CHECKS.md](DEVICE_CHECKS.md), section D).

### How it is measured

`npm run perf` (config in `perf/`, not part of `test:smoke` or the app bundle) drives the real app through its UI, like the smoke tests, and records every React commit through a small profiling hook: which components re-rendered, why (props from the parent, their own state, or a context change), and each component's own render time. `perf/probe.perf.tsx` checks that the hook works; `perf/measure.perf.tsx` holds the scenarios; `node perf/export-size.cjs <export dir>` gives the exact size of an Android export. Results go to `perf/out/<name>.json` (not committed; `PERF_OUT=<name>`).

Scenarios: mounting each of 25 screens, a keystroke in each of the 17 draft fields plus the phone number (3 fresh runs of 16 keystrokes, the first 3 of each run discarded), back, tab switch, language toggle and logout, the OTP screen ticking for 30 seconds, and typing in the chat with 2, 50, 200 and 500 messages.

### Limits

It runs on V8 with the test renderer, not on Hermes with native views. **Render counts are exact. Durations are only meaningful as ratios** between scenarios, and the first fields measured are slower because the engine is still warming up. The OTP tick has no duration: Jest's fake timers freeze the clock. Layout, native work, startup and frame rates cannot be seen here.

### Gates (set before measuring)

- a: a keystroke causes more than one commit.
- b: more than 30% of a keystroke's render time is outside the typed screen's own content.
- c: a screen mounts in more than 3x the median screen.
- d: chat typing at 200 messages costs more than 2x the 2-message cost.
- size: the export shrinks by at least 5% with no change to what is rendered.

### Baseline (before any Phase 4 change)

#### Size (exact)

| | Bytes | MB |
|---|---|---|
| JS bundle (Hermes bytecode) | 2037577 | 1.94 |
| Assets: 19 font files | 4076840 | 3.89 |
| Total | 6114417 | 5.83 |

The app uses one icon family (Ionicons, 381 KB). The other 18 font files in the export are never used.

#### A keystroke in each draft field

| Field | Domain | Commits | Component renders | App component renders | Render ms (relative) | Outside the screen |
|---|---|---|---|---|---|---|
| phone (session) | session | 1 | 68 | 24 | 3.61 | 14% |
| fullName | auth | 1 | 58 | 21 | 3.08 | 17% |
| password | auth | 1 | 58 | 21 | 1.16 | 18% |
| otp | auth | 1 | 70 | 23 | 1.04 | 17% |
| newPassword | auth | 1 | 57 | 21 | 1.42 | 19% |
| confirmPassword | auth | 1 | 57 | 21 | 1.40 | 18% |
| pickup | ride | 1 | 91 | 32 | 4.71 | 55% |
| dropoff | ride | 1 | 91 | 32 | 1.02 | 59% |
| chatDraft | chat | 1 | 55 | 17 | 1.37 | 46% |
| email | wallet/support | 1 | 67 | 23 | 1.67 | 36% |
| topUpAmount | wallet/support | 1 | 114 | 45 | 5.25 | 22% |
| supportDescription | wallet/support | 1 | 81 | 25 | 2.01 | 31% |
| vehicleMake | driver | 1 | 103 | 35 | 1.16 | 24% |
| vehicleYear | driver | 1 | 103 | 35 | 4.41 | 24% |
| rideFrom | driver | 1 | 82 | 29 | 0.87 | 32% |
| rideTo | driver | 1 | 82 | 29 | 0.90 | 32% |
| departure | driver | 1 | 82 | 29 | 1.76 | 30% |
| seatCount | driver | 1 | 82 | 29 | 4.70 | 30% |

Every keystroke is one commit. "Outside the screen" is the share of render time spent in the shell (header, tab bar, router) and navigation, which do not show the typed text.

#### Mounting a screen

| Screen (the navigation that opens it) | Component renders | App component renders | Render ms (relative) | vs median |
|---|---|---|---|---|
| login (app start) | 77 | 26 | 4.38 | 1.2x |
| signup | 59 | 20 | 3.86 | 1.0x |
| otp | 69 | 22 | 5.55 | 1.5x |
| forgot (phone) | 49 | 16 | 3.53 | 1.0x |
| forgot (new password) | 57 | 21 | 3.29 | 0.9x |
| home | 239 | 77 | 13.23 | 3.6x |
| rides | 98 | 31 | 5.79 | 1.6x |
| rides (searched) | 223 | 83 | 3.95 | 1.1x |
| ride detail | 113 | 39 | 2.36 | 0.6x |
| booking | 85 | 29 | 2.88 | 0.8x |
| map (passenger) | 112 | 33 | 3.34 | 0.9x |
| wallet | 123 | 44 | 11.65 | 3.2x |
| alerts | 94 | 25 | 9.43 | 2.6x |
| settings | 264 | 76 | 20.05 | 5.4x |
| profile | 68 | 22 | 2.15 | 0.6x |
| security | 87 | 24 | 2.77 | 0.8x |
| support | 84 | 24 | 1.39 | 0.4x |
| history | 98 | 39 | 2.68 | 0.7x |
| driver apply | 112 | 34 | 5.98 | 1.6x |
| driver home | 177 | 57 | 8.54 | 2.3x |
| offer ride | 85 | 28 | 1.41 | 0.4x |
| requests | 126 | 46 | 3.25 | 0.9x |
| map (driver) | 139 | 42 | 4.04 | 1.1x |
| chat | 58 | 16 | 1.96 | 0.5x |
| logout dialog | 244 | 84 | 5.91 | 1.6x |

Median of the screens other than the app start: 3.70 ms.

#### Chat typing as the chat grows

| Messages | Commits per keystroke | App component renders per keystroke | Render ms (relative) |
|---|---|---|---|
| 2 | 1 | 17 | 1.09 |
| 50 | 1 | 67 | 4.60 |
| 200 | 1 | 217 | 9.61 |
| 500 | 1 | 517 | 120.24 |

#### Other interactions

| Interaction | Commits | Component renders | App component renders | Render ms (relative) |
|---|---|---|---|---|
| tab switch (Home -> Rides) | 1 | 98 | 31 | 2.88 |
| tab switch (Rides -> Settings) | 1 | 264 | 76 | 5.20 |
| back (ride detail -> rides) | 1 | 227 | 80 | 6.61 |
| language toggle (Settings, en -> ar) | 1 | 240 | 76 | 3.19 |
| logout (confirm) | 1 | 73 | 25 | 1.28 |

The OTP screen ticking: 1 commit per second and 19 app component renders per second (local state in `AuthScreen`; the shell does not re-render).

#### Gate results

- **a: a keystroke causes more than one commit:** not triggered
- **b: more than 30% of a keystroke's render time is outside the typed screen:** TRIGGERED: pickup (55%), dropoff (59%), chatDraft (46%), email (36%), supportDescription (31%), rideFrom (32%), rideTo (32%)
- **c: a screen mounts in more than 3x the median (3.696 ms):** TRIGGERED: home (13.226 ms), wallet (11.651 ms), settings (20.051 ms)
- **d: chat typing at 200 messages costs more than 2x the 2-message cost:** TRIGGERED: ratio 8.802

### After the Phase 4 changes

#### Size (exact)

| | Bytes | MB | Change |
|---|---|---|---|
| JS bundle | 1703355 | 1.62 | -16.4% |
| Assets: 1 font files | 389724 | 0.37 | -90.4% |
| Total | 2093079 | 2.00 | -65.8% |

#### A keystroke in each draft field

| Field | Domain | Commits | Component renders | App component renders | Render ms (relative) | Outside the screen |
|---|---|---|---|---|---|---|
| phone (session) | session | 1 | 38 | 14 | 0.43 | 4% |
| fullName | auth | 1 | 49 | 18 | 0.91 | 5% |
| password | auth | 1 | 49 | 18 | 0.95 | 6% |
| otp | auth | 1 | 61 | 20 | 0.72 | 4% |
| newPassword | auth | 1 | 48 | 18 | 0.51 | 6% |
| confirmPassword | auth | 1 | 48 | 18 | 0.97 | 5% |
| pickup | ride | 1 | 42 | 18 | 3.63 | 4% |
| dropoff | ride | 1 | 42 | 18 | 3.61 | 5% |
| chatDraft | chat | 1 | 21 | 8 | 0.23 | 10% |
| email | wallet/support | 1 | 44 | 17 | 0.86 | 5% |
| topUpAmount | wallet/support | 1 | 91 | 39 | 4.62 | 2% |
| supportDescription | wallet/support | 1 | 58 | 19 | 1.19 | 4% |
| vehicleMake | driver | 1 | 80 | 29 | 1.54 | 3% |
| vehicleYear | driver | 1 | 80 | 29 | 0.89 | 3% |
| rideFrom | driver | 1 | 59 | 23 | 2.87 | 3% |
| rideTo | driver | 1 | 59 | 23 | 1.21 | 4% |
| departure | driver | 1 | 59 | 23 | 0.61 | 4% |
| seatCount | driver | 1 | 59 | 23 | 0.64 | 4% |

#### Mounting a screen

| Screen (the navigation that opens it) | Component renders | App component renders | Render ms (relative) | vs median |
|---|---|---|---|---|
| login (app start) | 77 | 26 | 5.78 | 1.2x |
| signup | 59 | 20 | 4.58 | 0.9x |
| otp | 69 | 22 | 4.17 | 0.8x |
| forgot (phone) | 49 | 16 | 2.64 | 0.5x |
| forgot (new password) | 57 | 21 | 2.57 | 0.5x |
| home | 239 | 77 | 11.69 | 2.3x |
| rides | 98 | 31 | 4.58 | 0.9x |
| rides (searched) | 223 | 83 | 5.42 | 1.1x |
| ride detail | 113 | 39 | 9.32 | 1.9x |
| booking | 85 | 29 | 6.89 | 1.4x |
| map (passenger) | 112 | 33 | 9.03 | 1.8x |
| wallet | 123 | 44 | 3.23 | 0.6x |
| alerts | 94 | 25 | 2.73 | 0.5x |
| settings | 264 | 76 | 6.55 | 1.3x |
| profile | 68 | 22 | 1.87 | 0.4x |
| security | 87 | 24 | 6.01 | 1.2x |
| support | 84 | 24 | 6.30 | 1.3x |
| history | 98 | 39 | 7.07 | 1.4x |
| driver apply | 112 | 34 | 8.41 | 1.7x |
| driver home | 177 | 57 | 4.09 | 0.8x |
| offer ride | 85 | 28 | 2.06 | 0.4x |
| requests | 126 | 46 | 2.87 | 0.6x |
| map (driver) | 139 | 42 | 6.58 | 1.3x |
| chat | 61 | 19 | 3.02 | 0.6x |
| logout dialog | 244 | 84 | 20.22 | 4.0x |

#### Chat typing as the chat grows

| Messages | Commits per keystroke | App component renders per keystroke | Render ms (relative) |
|---|---|---|---|
| 2 | 1 | 8 | 0.95 |
| 50 | 1 | 8 | 1.90 |
| 200 | 1 | 8 | 0.22 |
| 500 | 1 | 8 | 0.24 |

#### Other interactions

| Interaction | Commits | Component renders | App component renders | Render ms (relative) |
|---|---|---|---|---|
| tab switch (Home -> Rides) | 1 | 98 | 31 | 1.36 |
| tab switch (Rides -> Settings) | 1 | 264 | 76 | 3.28 |
| back (ride detail -> rides) | 1 | 227 | 80 | 2.98 |
| language toggle (Settings, en -> ar) | 1 | 240 | 76 | 2.88 |
| logout (confirm) | 1 | 73 | 25 | 1.68 |

#### Gate results

- **a: a keystroke causes more than one commit:** not triggered
- **b: more than 30% of a keystroke's render time is outside the typed screen:** not triggered
- **c: a screen mounts in more than 3x the median (5.002 ms):** TRIGGERED: logout dialog (20.216 ms)
- **d: chat typing at 200 messages costs more than 2x the 2-message cost:** not triggered

### Decisions

Each candidate from the plan, the gate it answers to, the numbers, and what was done. "Before" is the baseline above; "after" is the final measurement.

| # | Candidate | Gate | Result |
|---|---|---|---|
| 1 | Import Ionicons from its own entry (4-1) | size (at least 5%) | **Done.** The export went from 5.83 MB to 2.00 MB (-65.8%): the 19 font files (3.89 MB) became 1 (0.37 MB, -90.4%), and the JS bundle went from 1.94 MB to 1.62 MB (-16.4%). The rendered output is identical (the parity golden did not change). Whether startup is faster is a device question (D1, D2, D7). |
| 2 | Keep the shell and navigation off the keystroke path (4-2) | b | **Done.** The shell and the navigation provider read the app state and the session through two small contexts (`useAppControl`, `useSessionRole`) that change rarely. The share of a keystroke's render time spent outside the typed screen went from 14% to 59% (nine fields over the 30% gate) to 2% to 10%. Components rendered per keystroke: pickup 91 to 42, full name 58 to 49, top-up amount 114 to 91. |
| 3 | Memoize the `NavigationProvider` value | b | **Measured, not justified.** After 4-2 gate b is cleared and the navigation provider only re-renders when the screen, the history, the notice, the role or the Change-password return changes, which are navigations. A memoized value would change nothing a keystroke can reach. |
| 4 | Chat: do not re-render or walk the messages while typing (4-4) | d | **Done in two steps.** Memoizing each bubble made the render count flat; the time still grew because React walked every bubble on each keystroke, so the message list is memoized as well and React skips it. App components rendered per keystroke at 2, 50, 200 and 500 messages: 17, 67, 217, 517 before, 8, 8, 8, 8 after. Render time at 200 messages: 9.61 ms before, 0.22 ms after (500 messages: 120.24 ms before, 0.24 ms after). |
| 5 | `React.memo` on leaf components | b | **Measured, not justified.** After 4-2 a keystroke re-renders the typed screen's own content and almost nothing else (the state-owning provider is the rest). Those components render because the typed screen really re-renders; avoiding them would mean restructuring every screen for about a millisecond (relative) per keystroke. |
| 6 | Reduce the mount cost of the heaviest screens | c | **Gate triggered, nothing safe to do.** The screens with the most components are settings (264), logout dialog (244), home (239), rides (searched) (223) against a median of 98 component renders. There is no hotspot in the app's own code: a screen's own component takes about a tenth of its time and the rest is React Native's `View`, `Text`, `Pressable` and the icon component. The only way to cut it is to render fewer elements, which changes the rendered tree and the parity golden, so it was not done. The screen that crosses the gate changes from run to run (garbage-collection noise at a few milliseconds), so the timing is not reliable at this size. Device measurements D1 and D4 will show whether it matters on a phone. |
| 7 | DI-25: split `AppStateProvider` by domain (4-5) | b | **Not justified, closed.** Only one screen is mounted at a time, so there is no re-render across domains, and a split cannot make the typed screen render less. The measured waste, the shell re-rendering on keystrokes, was removed in 4-2 with two small contexts instead of five providers. |
| 8 | The OTP countdown | none | **No change.** One commit a second and 19 app components per second, in local state of `AuthScreen`; the shell does not re-render. Device check D5. |
| 9 | Lazy loading of screens | none | **Not applicable.** Expo already uses inline requires with Hermes bytecode; whether startup needs more is a device question (D1). |

Guards: `perf/budget.perf.tsx` (run by `npm run perf`) holds one budget per optimization, each written first and failing on the old code: S1 and S2 (icons are imported from the Ionicons entry only), K1 (a keystroke renders none of the shell, the router, the tab bar or the navigation provider, for eight fields in app state and session), and C1 (a chat keystroke renders and walks the same however many messages there are). They count renders and walked fibers, never time. The parity golden did not change at any point in Phase 4.

> Note (integration Phase 3, 2026-12-12): the Profile screen's typed field is now the name being edited (`nameDraft`); the e-mail field of the measurements above no longer exists. `perf/budget.perf.tsx` and `perf/measure.perf.tsx` measure the name field instead, and the session-name entry was dropped because the name draft is app state now.

## Security notes (Phase 5)

EcoRide talks to the backend in `code/backend` through `src/api/` (since integration Phase 1, sign-in is real; see [INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md)). This file records what was checked, the accepted npm findings, how data is handled today, and what a backend integration must do. Update it when any of that changes.

### 1. npm audit (DI-03)

Found at the start of Phase 5: **23 findings: 1 critical, 21 moderate, 1 low** (the earlier note of "22 moderate" was stale).

**None of them is shipped in the app.** An Android export with a source map lists 27 bundled `node_modules` packages. None of `cross-spawn`, `minimatch`, `glob`, `terser`, `node-forge` or `jest` is among them. The only trace is `@expo/cli/build/metro-require/require.js`, the small module loader, not the vulnerable code. Every finding is in build or test tooling reached through `expo` (CLI, Metro minifier, fingerprint) or `jest` / `jest-expo`.

#### Fixed (Phase 5-2)

Updated inside the version range the parents already declare (`package-lock.json` only, `package.json` unchanged, no Expo-pinned version touched):

| Package | Before | After | Advisory |
|---|---|---|---|
| `cross-spawn` | 7.0.6 | 7.1.2 | GHSA-ghv9-86vm-4v8m, command injection when spawning batch files on Windows (**critical**) |
| `terser` | 5.51.2 | 5.51.4 | GHSA-6jpm-p5cq-9q44, source map `sourcesContent` leak (moderate) |
| `node-forge` | 1.4.3 | 1.4.4 | GHSA-w73w-hhm4-q25p (low) |

After this: **20 findings, 0 critical, 0 high, 20 moderate.**

#### Accepted (dev tooling, not shipped)

| Package | Advisories | Reached through | Why it is accepted |
|---|---|---|---|
| `minimatch` (3.x, 9.x, 10.x) | GHSA-g3hv-75wg-m249 (DoS), GHSA-c859-jr93-m5j4 | `@expo/fingerprint`, `babel-plugin-istanbul > test-exclude` | Patterns come from this repository, never from untrusted input. The fix is minimatch 11, a major version the parent packages do not accept. |
| `glob` (7.x, 10.x, 13.x) | GHSA-3g3m-2fjr-6pw4 (AbortSignal), GHSA-qxr8-q827-836c (ignore patterns) | the `jest` and `test-exclude` chains | Same reason. The fix is glob 14, a major version. |
| `@expo/fingerprint`, `expo` | via `minimatch` | `expo` | Inherited. Clears when Expo updates its own dependency. |
| 17 `jest` / `@jest/*` / `babel-*` / `test-exclude` entries | via `glob` and `babel-plugin-istanbul` | `jest`, `jest-expo` | Inherited. Clears when Jest updates. |

Do not run `npm audit fix --force`. It proposes `expo@52.0.49` (an SDK downgrade) and `jest@30.4.2`. An `overrides` entry forcing a newer `minimatch` or `glob` would risk breaking Expo and Jest, and the risk it removes is nil for this app. Re-check the audit when Expo or Jest releases move.

`expo@58.1.0` (DI-15) is a separate step in Phase 6, before the final device pass.

#### Lint tooling (Phase 5-7)

`eslint` 9 and `eslint-config-expo` (Expo's own config, matched to SDK 58) were added as **dev dependencies only**: 224 packages in `node_modules`, none in the app bundle, no existing package changed version. `npm audit` before and after the install: **20 findings, the same 20 packages**, no new finding. `eslint` 10 was not used because `eslint-plugin-react` and `eslint-plugin-import` (inside the Expo config) do not declare support for it.

### 2. Data handling in the app

- **Stored:** only the login token, in `expo-secure-store` (encrypted by the operating system; `src/api/tokenStore.ts`). It is deleted at logout and when the backend refuses it. Everything else lives in React state and is gone when the app closes.
- **Logged:** nothing. There are no `console.*`, `alert()` or `debugger` calls in `src`; the lint rule `no-console` and test S8 keep it that way.
- **Sent:** only to the EcoRide backend, through `src/api/client.ts` (the one `fetch` call) and the Socket.io connection. The map tiles also come from the backend (its tile proxy, B30), so the phone talks to no other server. No analytics, crash reporting or clipboard use. The user can share a trip through the system share sheet (Share trip, integration Phase 11: the driver, the vehicle, the route and the arrival, sent only where the user chooses), and the SOS opens the dialler with 911 (`tel:911`); the app never calls by itself.
- **Passwords:** held in memory only, masked in every password field, cleared at logout (sign-in and sign-up in `AppStateContext`; the Change password, Change phone and Delete account screens keep theirs in the screen's own state and clear it on success). Typing a password never reaches the app-wide state of those three screens. The password fields declare `textContentType` and `autoComplete` (`password` / `current-password` at login, `newPassword` / `new-password` at sign-up and reset) so the OS password manager can offer or suggest one; test T pins it. A new password follows the backend rule (integration decision D1): 8-64 characters with at least one letter and one digit (sign-up and reset). Login only requires a typed password of at most 72 characters; the server decides. Passwords go only to the backend and are never stored on the device.
- **Phone number and name:** from the backend user (`SessionContext`, memory only), shown on screen, cleared at logout. Phone numbers must be Jordanian mobiles (the backend rule) and are never logged.
- **Sample data:** none is left in the app (integration Phase 10 removed the last fixtures; test S13 keeps demo text out). The test fixtures in `__tests__/` are fictional. The tracked files contain no `.env`, key or token.
- **Permissions:** location while the app is in use (searching near you, the pick-up and drop-off, and the driver's position during a ride, sent only to the ride's room while it is in progress), asked when needed; background location for the driver's trip only in a development build (Expo Go falls back to the foreground). The profile photo, the top-up proof and the documents are chosen in the system pickers, which give the app only what the user selects. Push notifications need a development build (integration Phase 13).

### 3. The backend connection (`src/api/`)

What the integration does, and what is still open:

1. **One client.** `src/api/client.ts` is the only `fetch` call. It reads the server origin from `process.env.EXPO_PUBLIC_API_BASE_URL` (the dot form: Expo inlines only that form at build time) and attaches the token in one place.
2. **Token (JWT).** Kept in memory (the client) and in `expo-secure-store`, never in plain storage. The same token authenticates the Socket.io connection (`auth: { token }`), which is closed at sign-out; a refusal on that connection ends the session like a 401, except a refusal of a token that was just replaced (`withTokenRotation`). Logout ignores a 401 (the session is ending anyway). Uploads have a 60-second timeout, other requests 15 seconds. A 401 on a request that carried it ends the session (the shell's handler: sign out, reset the navigation and the app state, show "Your session ended"). Logout also tells the server (`POST /auth/logout`).
3. **Secrets.** `EXPO_PUBLIC_*` values are public, since they are compiled into the app. Only the server origin is there; never put a secret in them.
4. **Logging.** Nothing is logged: no token, password, code, phone number or response body (lint `no-console`, test S8).
5. **Errors.** The app shows its own English and Arabic text for each error code (`src/api/errors.ts`), never the server's message.
6. **HTTPS (NFR03): open.** Development uses `http://` on the local network (Expo Go). A release build must use an `https://` origin; the deployment roadmap (backend F17) puts HTTPS in front of the server. Refusing `http://` outside development is a task for that roadmap's app build.

## Performance after the integration (integration Phase 12, 2026-12-13)

`npm run perf` on the connected app: the 16 budget and measurement tests pass. Same method and limits as the Phase 4 section above (V8 and the test renderer; render counts exact, durations only as ratios).

- **Gate a (one commit per keystroke):** met by every field.
- **Gate b (at most 30% of a keystroke's render time outside the typed screen):** met by every field; the worst is the phone number at 11%.
- **Gate c (a mount within 3x the median, 5.26 ms):** Home (24.9 ms) and Wallet (17.9 ms) are over. Both are now real screens that render several server lists at once (Home: the active bookings, the ratings prompt, the wallet card; Wallet: the summary and the 20-row ledger), and Home is the first screen measured, which runs while the engine is still warming up. Not changed: the budget tests (`perf/budget.perf.tsx`) pass, and a mount happens once per visit. Re-measure on a device (DEVICE_CHECKS, section D).
- **Gate d (chat at 200 messages within 2x the 2-message cost):** met.

| Field | Commits | Component renders | App component renders | Outside the screen |
|---|---|---|---|---|
| phone (session) | 1 | 33 | 13 | 11% |
| fullName | 1 | 45 | 16 | 6% |
| otp | 1 | 57 | 18 | 5% |
| pickup / dropoff | 1 | 15 | 5 | 0% |
| chatDraft | 1 | 25 | 11 | 9% |
| nameDraft | 1 | 69 | 31 | 4% |
| topUpAmount | 1 | 113 | 48 | 2% |
| supportDescription | 1 | 82 | 24 | 2% |
| vehicleModel / plateNumber | 1 | 118 | 47 | 2% |
| rideFrom / rideTo | 1 | 15 | 5 | 0% |
| seatCount | 1 | 76 | 28 | 3% |

Compared with the Phase 4 baseline, a keystroke renders fewer components in every field that still exists (the place fields 91 to 15: they are now the search fields of `PlaceField`, which own their text). Back, a tab switch and the language toggle each take one commit; a tab switch to Settings and the logout take two (the screen, then its first server answer).

## Merging with `main`

This page records how `performance-refactoring` was brought up to date with `main` (done 2026-12-02), why the plain merge conflicted, and the rule that keeps it from happening again.

### Rule: always merge pull requests with "Create a merge commit"

**On GitHub, merge every pull request with "Create a merge commit". Do not use "Rebase and merge" or "Squash and merge".**

Both of those write new commits to `main` with new hashes. Git then no longer sees that `main` and the branch share that work: the common base stays old, and the next merge conflicts in every file both sides carry, even when the content is the same. That is what happened here. It applies to PR #2 (`performance-refactoring` into `main`) and to every later one.

### What happened

An earlier dry run (`git merge-tree`) against `origin/main` at `9707949` (the rename of the Stitch mockups) was clean. By the time the branch was pushed, `origin/main` had moved on to `a474d1d`:

| Commits on `origin/main` since `3d3f36f` | What |
|---|---|
| `9707949` | Move the Stitch mockups from `stitch_ecoride_uiux/` to `design/stitch-mockups/` (38 pure renames) |
| 33 commits, `ba628e0` to `70af650` | **Replayed copies** of this branch's commits up to Phase 2E-8, on top of the rename: identical patches (`git cherry`, `git range-diff`), new hashes |
| `e8f48c0` | Move `REFACTORING_HISTORY.md` into `docs/` (already done on this branch, identical file) |
| `1fcc9b2`, `a474d1d` | Point `CLAUDE.md` at the new mockup path, then revert it (no net change) |

All of these are the project owner's own commits or copies of this branch's commits; no other work was involved.

Because of the new hashes, git's common base was still `3d3f36f`, and a plain merge conflicted in 50 files (45 add/add, 5 content). In every one of them, `main`'s version was identical to this branch's own Phase 2E-8 version (`23f4ed9`): `main` had nothing the branch lacked.

### How it was resolved

1. The result was simulated first: `git merge-tree --write-tree -X ours HEAD origin/main` finished without conflicts and differed from the branch by the 38 renames only (tree `a165692`).
2. `git merge --no-ff -X ours origin/main` on `performance-refactoring` (merge commit `eb3db3a`). A rebase was not used: it would have rewritten published history and needed a force push.
3. Proof that nothing was lost or brought back:
   - the merged tree is exactly the simulated one, `a165692`;
   - `git diff -M HEAD^1 HEAD` shows the 38 renames (similarity 100%) and nothing else.
4. The mockup path in [CLAUDE.md](../CLAUDE.md) was updated to `design/stitch-mockups/`.

`-X ours` was right **only** because of the check above (every conflicted file on `main` was an older version of this branch's own file). Do not use it for a merge that contains someone else's changes: resolve those file by file.

### Before pushing, every time

1. Scan the tracked files for secrets (no `.env`, keys or tokens).
2. `git fetch` and look at what moved on `origin/main`. If it holds changes the branch does not have, list them before merging.
3. Run `npm run typecheck`, `npm run lint`, `npm run test:smoke`, `npm run perf`, an Android export, and check the parity golden.
4. Push the working branch only, without force. `main` changes only through a pull request.

### Things to remember

- `.gitattributes` (`* text=auto eol=lf`) makes every checkout use LF, whatever `core.autocrlf` says, so teammates on Windows get the same bytes as the repository.
- The design mockups in `design/stitch-mockups/` are reference material only. No code or test reads them.
