| DI-36 | Pull to refresh on the Wallet is built (`PageScroll` `onRefresh`) but not verified: no Jest test can pull the scroll view | Row P12 of the integration final pass (a phone) | Low || DI-20 | Android device run of the manual checklist (sections I and J, hardware Back, auth keyboard, logout dialog) on a **physical** phone: the emulator part is done (integration Phase 12, DEVICE_CHECKS "Integration final pass"); a teammate runs the table on a physical Android phone with Expo Go | The owner's team, after integration Phase 12 | Medium || DI-34 | Expo Go limits: no FCM push on Android, background location limited. **Handled in the app:** the driver's GPS uses background location in a development build and falls back to the foreground in Expo Go (integration Phase 9). **Left:** push (Phase 13) and background tracking need a development build (`npx expo run:android`) and, for push, the owner's `google-services.json` | Phase 13 (the owner's Firebase file) | Medium || DI-32 | Screen elements nothing supports (e-mail, two-factor switch, Active sessions, Vehicle year, the Safety support category): **resolved**, all removed (Phase 3: e-mail, two-factor, Active sessions became "Log out on all devices"; Phase 5: Vehicle year; Phase 11: the Safety category, replaced by the backend's 5 categories and the SOS) | Done (integration Phases 3, 5, 11) | n/a || DI-27 | Driver application is smaller than the spec: **resolved**, three documents with their expiry dates, plate, colour, type and seat capacity (FR01, UC-ER-15) | Done (integration Phase 5) | n/a || DI-07 | Unlocalized fixtures and inline strings: **resolved**, the fixtures are gone (integration Phase 10) and every status, reason and error code the app shows has English and Arabic text (S12) | Done (integration Phases 7-12) | n/a |# Deferred Issues

Issues found during the audit and Phases 0–1 that are intentionally **not fixed yet**. Each entry has a target phase and a priority. Update the status here when an issue is fixed or the plan changes.

- Line numbers were taken at commit `27895fe` unless an entry says otherwise, and will drift as files change and are split in Phase 2. Test IDs refer to `__tests__/smoke/` and `docs/SMOKE_TEST_CHECKLIST.md`.
- **Priority:** High = wrong behavior users can hit, or a decision other work depends on. Medium = real defect or risk with a workaround or limited reach. Low = tidiness or minor.
- Anything that changes visible UI or business logic needs Amr's explicit approval before it is fixed.

| ID | Title | Target phase | Priority |
|---|---|---|---|
| DI-01 | Change password lands on Login without logout (D11): **resolved**, it stays signed in and returns to Security | Done (Phase 3, group A) | n/a |
| DI-02 | Auth back arrow has no accessibility label | **Fixed in Phase 2A (first task)** | Medium |
| DI-03 | npm audit: 23 findings (1 critical, 21 moderate, 1 low), none shipped: **resolved** (critical, low and 1 moderate fixed in range; 20 moderate dev-tooling findings accepted, see `docs/REFACTORING_HISTORY.md`) | Done (Phase 5-2) | n/a |
| DI-04 | BackHandler effect re-subscribes every render: **resolved** (`useAndroidBack`, one subscription) | Done (Phase 2F-3) | n/a |
| DI-05 | RTL double flip: **fixed and verified on iOS device** (option A, Phase 2C-pre) and **on the Android emulator** (2026-12-19: Settings, Home, booking cards, Sign up in Arabic all mirrored once) | Done | High |
| DI-06 | `Txt` without `rtl` (I9): **resolved, verified on iOS device** (`Txt` takes the language from the context) and on the Android emulator (2026-12-19) | Done in Phase 2D-4 | n/a |
| DI-07 | Unlocalized fixtures and inline strings | Backlog after Phase 6 | Low |
| DI-08 | Logout overlay is not a `Modal`: **resolved** by accessibility isolation, no `Modal` (iOS check by Amr pending) | Done (Phase 3-7) | n/a |
| DI-09 | Requests screen highlights no tab: **resolved** (the driver's Home tab is highlighted) | Done (Phase 3-6) | n/a |
| DI-10 | Two password policies (6 vs 12 characters): **superseded** by the backend rule (integration D1): a new password is 8-64 characters with a letter and a digit; login only needs a typed password | Done (integration Phase 1) | n/a |
| DI-11 | Login opens the last-used mode (spec UC-ER-02): the `login()` driver branch is **kept and pinned** by tests R1 and R2 | Done (Phase 3, group A) | n/a |
| DI-12 | `tabTo` sets the role as a hidden side effect: **resolved** (the role write was removed) | Done (Phase 2F-5) | n/a |
| DI-13 | Static greeting and always-on notification dot: **resolved**, the greeting follows the Jordan time of day and the bell dot shows only while something is unread | Done (integration Phase 2) | n/a |
| DI-14 | `npm run web` was missing its dependencies: **resolved**, web is not supported and the script is removed | Done (Phase 6-2) | n/a |
| DI-15 | `expo` was behind the SDK 58 expectation: **resolved**, `expo@~58.1.0` installed, `expo-doctor` 20/20 | Done (Phase 6-1) | n/a |
| DI-16 | TypeScript strictness gaps: **resolved** (strict flags on, `Txt` style typed) | Done (Phase 5) | n/a |
| DI-17 | One-off colors hardcoded: **resolved**, 31 hex and 3 `rgba` literals are now theme tokens with the same values (golden unchanged) | Done (Phase 5-5) | n/a |
| DI-18 | Auth header misaligned in Arabic (I6): **fixed and verified on iOS device** (by option A) and on the Android emulator (2026-12-19: Sign up title and back arrow on the right) | Done on iOS; Android in DI-20 | High |
| DI-19 | Chat bubbles in Arabic (I10): **closed, not reproducible on device** | Closed | n/a |
| DI-20 | Android device run of the manual checklist (sections I and J, hardware Back, auth keyboard, logout dialog) not done: a teammate runs it on a physical Android phone with Expo Go | Phase 6 (the one final device pass; moved from Phase 3 by decision 2026-12-02) | Medium |
| DI-21 | Input-rule gaps pinned by the K tests: **resolved** (login password, top-up amount, seats, documents) | Done (Phase 3-2 to 3-5) | n/a |
| DI-22 | Layouts that relied on the container's `direction: "rtl"`: **checked on iOS device, no action** | Closed | n/a |
| DI-23 | Vehicle-type pills have no radio accessibility role or state: **resolved** (Phase 3-1) | Done (Phase 3-1) | n/a |
| DI-24 | Jest defaults to 7 workers and thrashes memory on a cold cache: **resolved** (`maxWorkers: 2` in the Jest config) | Done (Phase 2C-0 commit) | n/a |
| DI-25 | `AppStateProvider` holds many unrelated states; split it by domain: **closed, not justified** by the Phase 4 measurements (the shell re-rendering on keystrokes was fixed with two small contexts) | Done (Phase 4) | n/a |
| DI-26 | `login()` used the Sign-up full-name draft as the display name: **resolved**, Login never sets the name (sign-up completion does, UC-ER-01) | Done (Phase 3, group A) | n/a |
| DI-27 | Driver application is smaller than the spec: 2 documents and no expiry dates, no plate, colour or seat capacity (FR01, UC-ER-15) | Backend integration | Medium |
| DI-28 | Top-up has no CliQ reference number or transfer time (FR03): **resolved**, the form asks for the amount, the reference, the transfer time and the proof | Done (integration Phase 4) | n/a |
| DI-29 | Login opens the last-used mode (UC-ER-02): **resolved**, the backend remembers it (`user.lastMode`) for login and for the session restored at startup | Done (integration Phase 1) | n/a |
| DI-30 | `tsconfig.json` kept `"types": ["node"]` only for `process.env`: **resolved**, `"types": []` and `src/env.d.ts` declares only `process.env.EXPO_PUBLIC_API_BASE_URL` | Done (integration Phase 1) | n/a |
| DI-31 | Two `eslint-disable-next-line` lines (`useOtpTimer`, `AppStateContext`) | Revisit with React Compiler or a timer/state change | Low |
| DI-32 | Screen elements nothing supports (not in the backend or X4): e-mail, two-factor switch, Active sessions, Vehicle year, the Safety support category. **Phase 3 removed e-mail, two-factor and Active sessions** (Active sessions became "Log out on all devices"); Vehicle year went in Phase 5 (done) and the Safety category goes in Phase 11 | Integration Phases 5, 11 (decision D4) | Medium |
| DI-33 | The backend keeps no list of notifications: the Notifications screen can only show what arrived while the app was open: **resolved by design** (D7), the list is this session's notifications | Done (integration Phase 2) | n/a |
| DI-34 | Expo Go limits: background location limited (the backend needs it to start a ride). The push part is void: push was dropped (F59, 2026-12-19) | Integration Phase 9 (decision D8) | Medium |
| DI-35 | Security > Change password was a preview (a real reset would end the session): **resolved**, it uses `POST /me/password` (F51) and stays signed in | Done (integration Phase 3) | n/a |
| DI-36 | Pull to refresh on the Wallet is built (`PageScroll` `onRefresh`) but not verified: no Jest test can pull the scroll view and the Phase 4 device check skipped it | Phase 5 device check | Low |
| DI-37 | Map tiles blocked by OpenStreetMap on the device: **resolved**, the tiles come through the backend tile proxy (B30, F53) | Done (integration Phase 9) | n/a |

---

## DI-01: Change password lands on Login without logout (checklist D11)

- **Description:** Security → "Change password" opens the **logged-out** forgot-password flow (phone → OTP → new password). After saving, the app goes to the Login screen **without logging out**. After logging in again, the role and the chat history survive, but the user's name resets to the default ("Maya Al-Salem"), because `login()` re-reads the signup name field, which is empty.
- **Evidence:** `App.tsx:1257` (the row calls `setResetStage(0); go("forgot")`); `App.tsx:339` and `:376` (`setUserName(fullName.trim() || "Maya Al-Salem")`); test `D11` in `__tests__/smoke/D_account.test.tsx`, which pins this behavior (its assertions must be updated when the flow changes).
- **Status: RESOLVED** (Phase 3 group A, Amr approved the design on 2026-12-02): Security > Change password keeps the user signed in. The app state has a new value, `resetReturn` (the saved stack to return to: `[...history, "security"]`, set by the Security row; `null` for the Forgot flow from Login). Save restores that stack with the notice (`restoreStack`), and so does Back from the new-password step (`back()`); going back through the history from the phone step or OTP ends the flow too. Back on Security still goes to Settings, because the history is restored. Role, name and chat survive (D11 was rewritten in place). The logged-out Forgot flow from Login is unchanged: it ends on Login (A17, B5, Q7).
- **Target phase:** Phase 3, group A (done).
- **Priority:** High.
- **Superseded** (integration Phase 3, 2026-12-12, decision D3): Change password now calls `POST /me/password` with the current and the new password and keeps the session (the server answers with a new token). The `resetReturn` stack and `restoreStack` were removed; section Q and D11 test the new flow.

## DI-02: Auth back arrow has no accessibility label

- **Description:** The back arrow on sign up, OTP and forgot-password screens has `accessibilityRole="button"` but no `accessibilityLabel`, so screen readers announce nothing meaningful and tests have to find it as "the first button in the scroll content".
- **Evidence:** `App.tsx:494`; helper `authArrowBack` in `__tests__/helpers.tsx`, used by the B-section tests (`B_auth_back.test.tsx`).
- **Target phase:** first task of Phase 2A (approved by Amr).
- **Status: FIXED in Phase 2A.** The arrow now has `accessibilityLabel={tr(rtl, "Back", "رجوع")}` (same label as the header arrow; the header is not rendered on auth screens, so it is unique there). `authArrowBack(t)` in `__tests__/helpers.tsx` and the B-section tests use the label, and B6 asserts the Login screen has no back arrow.
- **Priority:** Medium.

## DI-03: npm audit findings

- **Description:** `npm audit` reported **23 findings: 1 critical, 21 moderate, 1 low** (the first note said 22 moderate).
- **Evidence:** all are build or test tooling reached through `expo` (CLI, Metro minifier, fingerprint) and `jest` / `jest-expo`. An Android export with a source map bundles 27 `node_modules` packages and none of `cross-spawn`, `minimatch`, `glob`, `terser`, `node-forge` or `jest`, so **nothing is shipped in the app**.
- **Status: RESOLVED** (Phase 5-2): `cross-spawn` 7.0.6 to 7.1.2 (the critical one), `terser` 5.51.2 to 5.51.4 and `node-forge` 1.4.3 to 1.4.4 were updated inside their declared ranges (`package-lock.json` only; `package.json` and every Expo-pinned version unchanged). **20 moderate findings remain**, all `minimatch` / `glob` / Jest tooling whose fix is a major version the parents do not accept. They are accepted and listed with reasons in [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md). `npm audit fix --force` (which proposes an Expo downgrade) was not run.
- **Target phase:** Phase 5 (done).

## DI-04: BackHandler effect re-subscribes on every render

- **Description:** The hardware-Back `useEffect` has no dependency array, so it removes and re-adds the listener on every render (including once per second on the OTP screen). Functionally correct, small cost.
- **Evidence:** `App.tsx:457`–`:471`.
- **Status: RESOLVED** (Phase 2F-3): `useAndroidBack` (`src/hooks.ts`) subscribes once and always calls the latest handler; `AppShell` uses it. The new test N1 counts the subscriptions (it failed before with 9 and 10, now 1) and N2 pins a longer Back sequence; B, G and H2 stayed green.
- **Target phase:** Phase 2F (done).
- **Priority:** Low.

## DI-05: RTL double flip: confirmed on iOS device (Android unverified)

- **Status: FIXED and VERIFIED on an iOS device** (Amr, 2026-11-30; iPhone 14, iOS 26.7.3, Expo Go, Arabic via the in-app toggle). Option A was applied in Phase 2C-pre: `direction: "rtl"` removed from `PageScroll` and the auth scroll container, so rows flip once. After the change I1 to I8 are all correct on the device (I3, I4, I5, I6, I8 fixed; I1, I2, I7 unchanged). **Android RTL is still unverified on a device** (DI-20). I9 (DI-06) and I10 (DI-19) are separate and still open.
- **Description:** In Arabic, scroll content gets `direction: "rtl"` (which mirrors rows by itself) **and** rows also get a manual `flexDirection: "row-reverse"`, which mirrors them back. The app shell (header and tab bar) sits outside the scroll area, has no `direction: "rtl"`, and flips correctly once.
- **Device evidence:**
  - Failing: **I3** (Home greeting row), **I4** (ride card), **I5** (Settings row), **I8** (info and button rows in ride details and booking), all row layouts inside scroll content. The auth header (**I6**) fails too, by a related mechanism (DI-18).
  - Passing: **I1** (header: back arrow right, bell left), **I2** (tab bar: Home rightmost), **I7** (form text right-aligned; it does not depend on row direction).
  - Matches the style-prop evidence: header and tab bar have `row-reverse` and no `direction: "rtl"`; Home greeting row and Settings row have both.
  - Related, tracked separately: **I9** (DI-06), **I10** (DI-19).
- **Code evidence:** `App.tsx:494` and `src/components.tsx:251` (`direction: "rtl"`); 45 `row-reverse` expressions in `App.tsx`; tests `I-evidence-1` to `I-evidence-6` in `__tests__/smoke/I_rtl_evidence.test.tsx` (evidence only, not a visual check).
- **Target phase:** Phase 2D, together with the language context and a single RTL mechanism (decision: remove either the container `direction: "rtl"` or the manual `row-reverse` flips, never both). Needs Amr's approval, because it changes visible layout in Arabic. The `I-evidence` tests pin today's state and must be updated with the fix.
- **Priority:** High.

## DI-06: 33 `Txt` usages without the `rtl` prop

- **Status: RESOLVED, verified on an iOS device** (Amr, 2026-11-30; iPhone 14, iOS 26.7.3, Expo Go, Arabic via the in-app toggle). Phase 2D-4 made `Txt` take the language from the `LocaleContext`: in Arabic mode it is right-aligned and uses `writingDirection: "auto"`, so Arabic reads right to left while Latin or number data (amounts, names with periods, times, ratings) keeps its order. On the device the I9 lines (Home booking rating, driver ride line), ride-details labels, wallet and signed amounts, names with periods, times, the CO₂ chip, the chat counter and the notice periods all render correctly and right-aligned. English unchanged. **Android is still unverified on a device** (DI-20). The count in the title (33) was a miscount; a proper parse found 46 `Txt` without `rtl`, 17 of them showing translated text.
- **Description:** Many `Txt` elements (names, ratings, some Arabic lines) omit `rtl`, so Arabic text can be left-aligned inside a right-to-left layout (for example the Home booking rating line and the driver ride line). This also changes visible alignment when fixed, so it needs approval.
- **Evidence:** `grep -n "<Txt" App.tsx | grep -vc rtl` gives 33. **Confirmed on iOS device: I9 failed** (Arabic text left-aligned; Amr, 2026-11-30, iPhone 14, iOS 26.7.3, Expo Go). Re-checked after option A: **I9 still fails**, as expected, and it is now the **only RTL item left for Phase 2D** (DI-19 was closed as not reproducible) (iPhone 14, iOS 26.7.3, Expo Go, Arabic via the in-app toggle). Android unverified (DI-20).
- **Target phase:** Phase 2D. Making `Txt` read language from a context fixes the whole class at once, and avoids touching 33 call sites twice.
- **Priority:** Medium.

## DI-07: Unlocalized fixtures and inline strings

- **Description:** Mock data and some inline arrays are English-only even in the Arabic UI: ride `co2` labels, history status chips (Completed / Cancelled / No-show), notification titles, the `JOD` currency, and the "Good morning," pattern in places. Localization is **not in the current roadmap** (Amr's decision, treated as final for now).
- **Evidence:** `src/fixtures.ts:16`, `:29`, `:42` (`co2`), `:51` (`status`); `App.tsx:1360`–`:1362` (history); alert titles in `renderAlerts`; test `C16` asserts the English alert titles.
- **Target phase:** backlog after Phase 6, because localization is outside the approved roadmap. Phase 2A moves the data to `src/fixtures.ts` but does not translate it.
- **Priority:** Low.

## DI-08: Logout overlay is not a `Modal`

- **Description:** The logout confirmation is an absolutely positioned `View`, so there is no focus trap and assistive technology can still reach content underneath. Android Back already closes it (tested in H2).
- **Evidence:** `App.tsx:1699`–`:1722` (overlay render), `App.tsx:2350` (`logoutOverlay` style); tests `H1`–`H4`.
- **Status: RESOLVED** (Phase 3-7, Amr chose option 1 on 2026-12-02: accessibility isolation, no `Modal`): while the dialog is open, the screen behind it gets `accessibilityElementsHidden` (iOS) and `importantForAccessibility="no-hide-descendants"` (Android), and the dialog is `accessibilityViewIsModal`. The props are only added while the dialog is open, so the layout and every other screen are unchanged. New test H7 (it failed before the change). The parity golden changes for `logout-dialog` (en, ar) only. **To check by hand:** VoiceOver on the iPhone (Amr) and TalkBack on Android (the teammate, `docs/DEVICE_CHECKS.md` 3.4). Jest can only check the props and what the accessibility queries can see; it cannot run a screen reader.
- **Target phase:** Phase 3 (done).
- **Priority:** Medium.

## DI-09: Requests screen highlights no tab

- **Description:** On the driver `requests` screen no bottom tab is highlighted, because the driver tab list has no "requests" entry. Changing it alters visible UI, so it needs approval (for example, highlight "Home").
- **Evidence:** `App.tsx:187` (driver tab list), `App.tsx:476` (`showTabs`); test `E7` pins the current behavior ("no tab selected").
- **Status: RESOLVED** (Phase 3-6, Amr chose option 2 on 2026-12-02): on `requests` the driver's Home tab is shown as selected (the route table has `highlightTab: "driverHome"` and `AppShell` passes `activeTab(screen)` to the tab bar). Requests is still a root screen with no tab of its own. E7 was rewritten (it pinned "no tab selected"). The parity golden changed for `requests` (en, ar) only: the Home tab gets the standard selected look.
- **Target phase:** Phase 3 (done).
- **Priority:** Low.

## DI-10: Two password policies

- **Description:** Login and sign up accept passwords of 6 or more characters, but the reset flow requires 12 or more with upper and lower case, a number and a symbol. This is a business-logic decision, not a refactoring one.
- **Evidence:** `App.tsx:329`, `:585` (6), `:700` (12); placeholders at `:576` and `:681`; tests `A6`, `A16`, `A17`.
- **Status: RESOLVED** (Phase 3-8, Amr chose option 2 on 2026-12-02; the spec has no length rule, so this is the project's own decision): a NEW password (sign-up and reset) must be 12+ characters with a lowercase letter, an uppercase letter, a digit and a symbol (one shared `isStrongNewPassword` in `src/validation.ts`; `RESET_PASSWORD_MIN_LENGTH` is now `NEW_PASSWORD_MIN_LENGTH`). Login still only checks an existing password (6+, plus the all-space rule from DI-21 #4). The Sign-up placeholder is now "12+ characters" / "12 حرفاً على الأقل", and its notice reads "Complete all fields; the password needs 12+ characters with uppercase and lowercase letters, a number, and a symbol." / "أكمل الحقول؛ تحتاج كلمة المرور إلى 12 حرفاً على الأقل مع أحرف كبيرة وصغيرة ورقم ورمز." Tests: the sign-up password in the test data is now `SIGNUP_PASSWORD` (`Abcdefgh1234!`) in A, B, K, L, M and P; A6, K2a, K2b and the notice in K changed text; K2c was replaced by K2c1-K2c6 (rejections) and K2d (accepted). The parity golden changes for `signup` (en, ar) only: the password placeholder.
- **Target phase:** Phase 3 (done).
- **Priority:** Medium.
- **Superseded** (integration Phase 1, 2026-12-12, decision D1): the backend's rule (backend-fixes Part C) replaced both. A new password (sign-up, reset) is 8-64 characters with at least one letter and one digit; login only needs a typed password of at most 72 characters. Tests K1-K5 pin the boundaries.

## DI-11: Login opens the last-used mode (spec UC-ER-02): keep the `login()` driver branch

- **Description:** `login()` opens `driverHome` when `isDriver` is true and `home` otherwise. In a fresh session `isDriver` is false at login (logout resets it, H6), so the driver branch only runs when the role survived (today through the Change-password flow, D11). It was first filed as a dead branch to remove. **Decision (Amr, 2026-12-02): keep it.** Spec UC-ER-02 says login "opens the home screen in the last used mode", so opening Driver home when the role is driver matches the spec. What is missing is *remembering* the last-used mode across logout: that is DI-29.
- **Evidence:** `src/screens/auth/LoginView.tsx` (`replaceWith(isDriver ? "driverHome" : "home", ...)`); D11 asserts that the role survives and the re-login opens Driver home. A new test in Phase 3 (group A) pins the branch directly.
- **Dependency:** none. It was grouped with DI-01 and DI-26 because one flow reaches it; after the group A change (stay signed in) the Change-password flow no longer passes through Login, so the branch is pinned by its own test.
- **Status (Phase 3 group A):** the driver branch is **kept and pinned**. After the Change-password change nothing in the UI reaches Login with the role set to driver (the role resets on logout and nothing is stored between sessions: DI-29), so tests R1 (role driver at Login opens Driver home) and R2 (role passenger opens Home) build the providers and the shell themselves and set the role before login, standing in for "the last-used mode was remembered". R is the one smoke test that does not drive `App` alone; its header comment links DI-29.
- **Target phase:** Phase 3, test only (done).
- **Priority:** Low.

## DI-12: `tabTo` sets the role as a hidden side effect

- **Description:** `tabTo("driverHome" | "requests")` calls `setIsDriver(true)`. Navigation silently changes the role, which makes the role hard to reason about once state moves into contexts.
- **Evidence:** `App.tsx:300`.
- **Status: RESOLVED** (Phase 2F-5, Amr approved 2026-12-01): `tabTo` no longer calls `setIsDriver(true)`. Checked first: `tabTo("driverHome" | "requests")` is only called by the driver tab bar and by the Manage button on Driver home, which are only reachable when the role is already driver, so the write changed nothing on any reachable path. The golden stayed identical.
- **Target phase:** Phase 2F (done).
- **Priority:** Medium.

## DI-13: Static greeting and always-on notification dot

- **Description:** The Home greeting always says "Good morning," regardless of the time, and the notification dot is always shown. These are demo placeholders.
- **Evidence:** `App.tsx:737` (greeting), `App.tsx:750` (`notificationDot`); test `A4`/`C1` assert "Good morning,".
- **Target phase:** backlog after Phase 6; revisit when real notifications or data exist.
- **Priority:** Low.
- **Status: RESOLVED** (integration Phase 2, 2026-12-12): the greeting is Good morning / afternoon / evening by the Jordan hour (`greetingPeriod` in `src/utils.ts`; the tests fix the clock at 10:00 in Jordan); the bell dot (`UnreadDot`) shows only while a notification is unread. `isAt.home` now matches any greeting.
- **Later (2026-12-17):** the greeting itself was removed from both homes (docs/Archive/DRIVER_UI_PLAN.md, docs/Archive/PASSENGER_UI_PLAN.md), with `useGreeting` and `greetingPeriod`.

## DI-14: `npm run web` was missing its dependencies

- **Description:** `package.json` had a `web` script, but `react-dom`, `react-native-web` and `@expo/metro-runtime` were not installed, so it could not run.
- **Status: RESOLVED** (Phase 6-2, decided by Amr 2026-12-02: option A): **web is not supported.** The spec is a mobile app for iOS and Android, and the admin dashboard is a separate project. The `web` script was removed, no dependency was added, and the README and `CLAUDE.md` say so. Test S9 fails if a `web` script or one of the three web packages returns.
- **Target phase:** Phase 6 (done).

## DI-15: `expo` was behind the SDK 58 expectation

- **Description:** `expo-doctor` reported `expo` 58.0.25 installed while ~58.1.0 was expected (19 of 20 checks passed).
- **Status: RESOLVED** (Phase 6-1): `npx expo install expo@~58.1.0` (`package.json` now pins `~58.1.0`). The lockfile changed 46 packages, none added or removed: the `expo` family (`expo` 58.1.0, `expo-modules-core` 58.2.0, `@expo/fingerprint` 0.22.0, `@expo/cli` 58.1.22, `@expo/metro-config` 58.0.24, `babel-preset-expo` 58.0.27, `expo-file-system` 58.0.15), Babel 7.29.x patch releases and a few small utilities. `npx expo-doctor` now passes 20 of 20. `npm audit` is unchanged (the same 20 moderate dev-tooling findings, 0 critical). The Android export grew by 287 bytes (1,704,336 vs 1,704,049 for the JS bundle; the assets are identical). The public Expo changelog had no 58.1.0 entry, so the release notes were not read; the dependency ranges of the two versions were compared instead. The device pass (Phase 6) runs on this version.
- **Target phase:** Phase 6 (done).

## DI-16: TypeScript strictness gaps

- **Description:** only `strict` was on. Counted at the start of Phase 5: 0 errors for `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noImplicitOverride`, `noUnusedParameters`, `exactOptionalPropertyTypes` and `allowUnreachableCode: false`; 25 for `noUnusedLocals` (all an unused `import React`); 19 for `noUncheckedIndexedAccess` (5 files); 1 for `noPropertyAccessFromIndexSignature`.
- **Status: RESOLVED, fully closed** (Phase 5-4, 5-6 and the Phase 5 wrap-up): all of those flags are on in `tsconfig.json` except `noPropertyAccessFromIndexSignature`, which stays **off on purpose**: its one error is `process.env.EXPO_PUBLIC_API_BASE_URL`, and Expo inlines only the dot form at build time, so the bracket form it asks for would silently break the setting. The 19 index cases were `selectedRide` (typed `Ride | undefined` because it came from `sampleRides[0]`: now checked once in `initialState.ts`), `restoreStack` and `back` in `NavigationContext` (an explicit `undefined` guard that never fires for valid data) and the Support category list (a typed list). Test S5 fails if any of these flags is removed.
- **Also fixed:** `Txt` now types `style` as `StyleProp<TextStyle>` instead of a plain `object` (type only; the golden is unchanged).
- **Moved:** the `"types": ["node"]` setting is not a strictness gap: `process.env` needs it (removing it gives TS2591 in `ecoRideApi.ts`). It is tracked as DI-30.
- **Target phase:** Phase 5 (done).

## DI-17: one-off colors still hardcoded

- **Description:** after Phase 2A, **27 distinct hex values (31 uses) and 3 `rgba(...)` values** were still written inside components and screens, none equal to a palette token.
- **Status: RESOLVED** (Phase 5-5): each literal became a named token in `src/theme.ts` (`palette.lineFaint`, `palette.placeholder`, `palette.overlay`, ...) with **exactly the same value**, named by use. Near-duplicates (for example `#E5EAE5`, `#E6ECE6` and `#E8F1E8`) were deliberately **not** merged, because merging changes pixels; that stays a design decision. Test S6 fails on any hex or `rgba` literal outside `theme.ts`. The parity golden is byte-identical.
- **Target phase:** Phase 5 (done).

## DI-18: Auth header misaligned in Arabic (checklist I6)

- **Status: FIXED and VERIFIED on an iOS device** (iPhone 14, iOS 26.7.3, Expo Go, Arabic via the in-app toggle): option A (DI-05) removed the container `direction: "rtl"`, so the existing `alignItems: "flex-end"` is the right edge. I6 is correct. Android unverified (DI-20).
- **Description:** On sign up, OTP and forgot-password in Arabic, the title and back arrow are not on the right. Suspected cause: the auth scroll content has `direction: "rtl"`, and the header additionally gets `alignItems: "flex-end"`. In a column, `flex-end` is the cross-axis end; under `direction: "rtl"` the cross-axis end resolves to the **left**, so the manual alignment cancels the automatic mirroring. This is the same double-mirroring family as DI-05, but a different property (`alignItems`, not `row-reverse`), so it is listed separately. Suspected, not proven; iOS only so far.
- **Evidence:** device result **I6: F** (Amr, 2026-11-30, iPhone 14, iOS 26.7.3, Expo Go). `App.tsx:494` (`direction: "rtl"` on the auth scroll content) and `App.tsx:505` (`rtl && { alignItems: "flex-end" }` on the auth header); test `I-evidence-5` (both style props present). Android unverified (DI-20).
- **Target phase:** Phase 2D, fixed in the same change as DI-05 (one RTL mechanism). Needs Amr's approval (visible layout change).
- **Priority:** High.

## DI-19: Chat bubbles in Arabic (checklist I10)

- **Status: CLOSED, not reproducible on device** (Amr, 2026-11-30; iPhone 14, iOS 26.7.3, Expo Go). On a re-check in Arabic, Amr's messages are on the left and the other person's on the right, which is the expected layout, and the tails and text look fine. The earlier I10 failure was most likely a mis-mark: the chat screen was not changed by option A. **Removed from the Phase 2D plan.** The notes below are kept only as the record of the analysis; the corner "tails" are indeed not mirrored in code (`chatBubbleMine` keeps `borderBottomRightRadius`), but Amr saw no problem on the device, so no change is planned. The sender label ("Sam K.") is a `Txt` without `rtl`, which falls under DI-06.
- **Description:** Device result **I10: F**. This is **not** the double flip: the chat screen is not inside a `direction: "rtl"` container (verified on the real element tree: no ancestor of a bubble has `direction`). Suspected causes, from the code and the element tree in Arabic:
  1. **Corner "tails" are not mirrored.** The bubble side is mirrored by `alignSelf`, but the tail corners are hardcoded: "mine" keeps `borderBottomRightRadius: 5` while sitting on the left, and "other" keeps `borderBottomLeftRadius: 5` while sitting on the right, so the tails are on the wrong sides.
  2. **Sender label** ("Sam K.") is a `Txt` without `rtl`, so it is left-aligned (`textAlign: "left"`) while the message text in the same bubble is right-aligned (DI-06 family).
  3. **Unconfirmed expectation:** the checklist expects "mine on the left, others on the right" in Arabic, which is what the code does. If the device showed something else, or if the expectation itself is wrong (some chat apps keep "mine" on the right in RTL), the cause is different. **Amr to confirm what exactly looked wrong** (bubble side, tail corner, label alignment, or something else) before this is fixed.
- **Evidence:** device result I10: F (Amr, 2026-11-30, iPhone 14, iOS 26.7.3, Expo Go). `App.tsx:1593`-`1594` (bubble `alignSelf` override and sender label), `App.tsx:2270`-`2280` (`chatBubbleMine`/`chatBubbleOther` with `borderBottomRightRadius`/`borderBottomLeftRadius`). Element tree in Arabic (temporary debug test, removed): other bubble `alignSelf: flex-end` with `borderBottomLeftRadius: 5`; mine bubble `alignSelf: flex-start` with `borderBottomRightRadius: 5`; sender label `textAlign: left`; no ancestor with `direction`. Android unverified (DI-20).
- **Re-check after option A:** first reported as still failing; later re-checked and found fine (see Status).
- **Target phase:** none (closed).
- **Priority:** n/a.

## DI-20: Android device run of the manual checklist not done

- **Description:** Sections I (RTL layout) and J (cold start, background, keyboard) were run on **iOS only** (iPhone 14, iOS 26.7.3, Expo Go; all of J passed). The automated Jest suite uses the Android preset but is a simulation and cannot judge layout, startup or keyboard behavior. **Android RTL is still unverified on a device**, and RTL layout can differ between platforms.
- **Evidence:** Amr's device results (2026-11-30); the Jest suite's `I-evidence-*` tests only record style props.
- **Target phase:** Phase 6 (the final device pass; it was Phase 3).
- **Moved to Phase 6 (Amr, 2026-12-02):** all manual device checks (this one, the Phase 3 iPhone re-check, VoiceOver H7 and E17) are done in ONE final pass in Phase 6. The running list is `docs/DEVICE_CHECKS.md`.
- **Decision (Amr, 2026-12-02):** a teammate runs a short Android checklist on a physical Android phone with Expo Go: sections I and J, hardware Back, the keyboard in the auth screens, and the logout dialog. The checklist is `docs/DEVICE_CHECKS.md`.
- **Priority:** Medium.

## DI-21: Input-rule gaps pinned by the K characterization tests

- **Description:** While writing the boundary tests (2B-1) I found four behaviors that look like gaps. They are **pinned as they are today**, so Phase 2B changes none of them; whether to change them is a business-logic decision.
  1. **Top-up amount is not checked as a number.** Any non-blank text (for example "abc") passes once evidence is added.
  2. **Seats are not validated** when previewing a ride. Any text, including "abc", is accepted.
  3. **The same document can be tapped twice** in Driver apply and the counter reaches 2/2, because each tap adds one up to a maximum of two without tracking which document it was.
  4. **The login password is not trimmed**, so a password of 6 spaces is accepted (phone numbers and names are trimmed).
- **Status (Phase 3, decisions by Amr 2026-12-02):** ALL FOUR RESOLVED. #4 (login password), Phase 3-2: an all-space password is rejected with the existing login notice; a password with a real character still counts by its full length (K1e updated). #1 (top-up amount), Phase 3-3: the amount must be a positive number written with digits and an optional decimal point (trimmed; "10", "10.5", ".5" pass; "abc", "0", "-5", "1e3" fail) and shows the new notice "Enter a valid amount." / "أدخل مبلغاً صحيحاً."; a blank amount or missing evidence keeps the old notice (K9 rewritten, K9b added). #2 (seats), Phase 3-4: seats must be a whole number of 1 or more, with no maximum for now (the spec rule is 1 to capacity minus 1, FR14, but the prototype has no capacity field: DI-27); the start and destination are still checked first; new notice "Enter the number of seats (1 or more)." / "أدخل عدد المقاعد (1 أو أكثر)." (K10 rewritten). #3 (documents), Phase 3-5: the app state keeps which documents were previewed (`documentsPreviewed`, replacing `documentCount`), so tapping the same document twice counts once and both documents are needed (K12 rewritten); the screen looks the same.
- **Evidence:** tests `K9` (top-up), `K10` (seats), `K12` (repeated document tap) and `K1e` (login spaces) in `__tests__/smoke/K_validation_boundaries.test.tsx`; code: `topUpAmount.trim() || !evidenceAdded` check, `setDocumentCount((count) => Math.min(count + 1, 2))`, and the `login()` password check in `App.tsx`.
- **Target phase:** Phase 3, with Amr's approval for each (they change what input is accepted). When one is fixed, its K test must be updated in the same change.
- **Priority:** Medium.

## DI-22: Layouts that relied on the container's `direction: "rtl"` (side effects of option A)

- **Status: CLOSED, checked on an iOS device, no action** (Amr, 2026-11-30; iPhone 14, iOS 26.7.3, Expo Go, Arabic via the in-app toggle). All eight items (wallet rows, icon buttons, booking status row, language toggle, brand mark, OTP boxes, CO₂ chip, two-factor switch) look right in Arabic; no manual flips are needed. The description below is kept as the record of what was checked. Android not checked (DI-20).
- **Description:** Phase 2C-pre removed `direction: "rtl"` from `PageScroll` and the auth scroll container (DI-05, option A). The change itself is two lines, and an element-tree comparison of 25 screens in both languages shows **nothing else changed**: English is identical on all 25, and in Arabic the only difference is that property. But some layouts have **no manual `row-reverse` of their own** and were being mirrored *only* by that container direction. In Arabic they are no longer mirrored, which may be a regression for some and arguably better for others. This is what to judge on the device:
  1. **Wallet activity rows** (`transactionCard`: icon, title, amount): were mirrored, now left-to-right. Likely a regression in Arabic.
  2. **Buttons with an icon** (`Button`'s row; 7 buttons have one, e.g. "Charge account", "Find a ride", "Create new ride"): icon was on the right of the label, now on the left. Likely a regression.
  3. **Booking status row** (`previewStatus`: clock icon and text on the booking screen): was mirrored, now left-to-right.
  4. **Language toggle on auth screens** (`authLanguage`: icon and label): icon side swapped.
  5. **Brand mark on the login screen** (`brandLockup`: leaf and "EcoRide"): was mirrored, now left-to-right. Arguably better, since a logo usually does not mirror.
  6. **OTP boxes** (`otpRow`): digits used to fill from the right, now from the left. Arguably better, since digits are usually entered left to right.
  7. **Home CO₂ chip under a booking** (a `Chip` with `alignSelf: "flex-start"` directly in a column): was on the right in Arabic, now on the left. Likely a regression.
  8. **Two-factor switch knob** (`switchKnobOn` with `alignSelf: "flex-end"`): the ON knob was on the left in Arabic (mirrored), now on the right.
  Items 5 and 6 are matters of taste; 1, 2, 3, 4, 7 and 8 would need a manual flip (the same `rtl && row-reverse` or an `rtl`-aware alignment) to keep the old mirrored look.
- **Evidence:** `grep` over the style definitions: every style with `flexDirection: "row"` was checked for a manual `row-reverse` at its use sites. Only these have none: `brandLockup`, `authLanguage`, `otpRow`, `previewStatus`, `transactionCard`, and `Button`'s inner row in `src/components.tsx`. Direction-dependent alignment: `Chip` (`alignSelf: "flex-start"`, `src/components.tsx`), `switchKnobOn` (`alignSelf: "flex-end"`). Element-tree comparison before and after (temporary harness, removed): 50 snapshots, English identical, Arabic differs only by `contentContainerStyle.direction`. The chat screen has no scroll container and is unchanged. Not yet verified on a device.
- **Target phase:** Phase 2D, decided after Amr's iPhone re-check of I1-I10 and a look at the items above. Needs Amr's approval (visible change).
- **Priority:** High until the device re-check shows how bad each item is.

## DI-23: Vehicle-type pills have no radio accessibility role or state

- **Description:** In Driver apply, the "Electric" / "Hybrid" pills are `Pressable`s without `accessibilityRole="radio"` or `accessibilityState={{ selected }}`, unlike the payment-method pills (ride details) and the support-category pills, which have both. Screen readers do not announce which vehicle type is selected. Found while planning Phase 2C; deliberately **not changed** there (Amr's decision), so the extraction keeps today's semantics.
- **Evidence:** the vehicle-type `Pressable` in `renderDriverApply` (`App.tsx`), compared with the payment pills (`accessibilityRole="radio"`) in `renderRideDetail` and the support categories in `renderSupport`; Phase 2C UI parity test (`L_ui_parity`) pins the current props.
- **Status: RESOLVED** (Phase 3-1, Amr approved option 1 on 2026-12-02): the vehicle-type pills now have `accessibilityRole="radio"` and `accessibilityState={{ selected }}`, same look. `ChoiceChips` no longer has a `radio` option: every pill group has both. New test E17 (it failed before the change). The parity golden changes for `driver-apply` (en, ar) only: per language two pill elements gain the role and the selected state, nothing else.
- **Target phase:** Phase 3 (done).
- **Priority:** Low.

## DI-24: Jest's default worker count thrashes memory on a cold cache

- **Status: RESOLVED** (Amr approved, 2026-11-30): `"maxWorkers": 2` added to the `jest` block of `package.json`, in the 2C-0 commit. Verified with a cold cache (`npx jest --clearCache`, then `npx jest`).
- **Description:** Jest picks 7 workers on this 8-core, 7.7 GB machine. On a **cold cache** each worker compiles React Native at the same time and Windows pages heavily (about 4,100 pages/s while VS Code and a browser were also open). The first test of each suite then exceeds the 30 s `testTimeout` and fails (7 failures, one per suite), and the run took 574 s. With **2 workers** the same cold run passed everything (11 of 11 suites, 299 tests) in 94 s. The failures are an infrastructure effect, not an app problem; warm runs (about 20 s) are unaffected.
- **Evidence:** 2C-pre commit verification (2026-11-30): `npx jest --no-cache` and `npx jest` after `npx jest --clearCache` both failed the same 7 first-in-suite tests at 30 s; `npx jest --maxWorkers=2` after `--clearCache` passed 299 of 299 in 94 s. `npx jest --showConfig` shows `maxWorkers: 7`.
- **Fix (applied, was proposed):** set `"maxWorkers": 2` in the `jest` block of `package.json`. Until then all my checks and cold-cache verifications use `--maxWorkers=2`.
- **Target phase:** as soon as approved (it is a one-line test config change).
- **Priority:** Medium (it makes cold verification unreliable, and could affect anyone cloning the repo on a low-memory machine).

## DI-25: `AppStateProvider` holds 36 unrelated states; split it by domain

- **Description:** In Phase 2E the app-level state moves out of `AppContent` into one `AppStateProvider` (36 values: navigation excluded, which has its own provider). This is an intermediate step. It keeps every draft alive when a screen unmounts (checklist D5, E5, E13, H5), and it keeps the typed logout reset in one place. But it is one context with unrelated values: any change re-renders every consumer. Planned split: auth (fullName, password, otp, otpPurpose, resetStage, newPassword, confirmPassword), ride (pickup, dropoff, searchDone, selectedRide, paymentMethod), driver (vehicle fields, documents, terms, ride form), wallet/support (topUpAmount, evidence, support fields, twoFactorPreview, email), chat (chatDraft, chatMessages, messageCount). Each provider keeps its own slice of `INITIAL_APP_STATE` and its own logout reset.
- **Evidence:** `src/state/initialState.ts` (36 keys in 6 groups) and the Phase 2E plan. The draft tests in `__tests__/smoke/M_draft_persistence.test.tsx` guard the behavior while this is split.
- **Status: CLOSED, not justified** (Phase 4, decided from the measurements in `docs/REFACTORING_HISTORY.md`): only one screen is mounted at a time, so a keystroke re-renders no other domain's screen, and a split by domain cannot make the typed screen render less. The one measurable waste was the shell and the navigation provider re-rendering on every keystroke (up to 59% of a keystroke's render time on small screens). Phase 4-2 removed it with two small contexts, `useAppControl` and `useSessionRole`, that change rarely and are the only ones the shell and navigation read; afterwards the share outside the typed screen is 2% to 7%. The provider still holds all the values in one place, which keeps the typed logout reset and the draft behavior (M tests) simple.
- **Target phase:** Phase 4 (done).
- **Priority:** Medium.

## DI-26: `login()` uses the Sign-up full-name draft as the display name

- **Description:** `login()` sets the display name with `setUserName(fullName.trim() || DEFAULT_USER_NAME)`. `fullName` is the draft from the Sign-up form. If someone types a name on Sign up, goes back to Login and logs in, the app shows that name for the demo user (Home greeting, Settings, Profile). Without a typed name it shows the default (Maya Al-Salem). Logout clears the draft and the name. This is existing behavior: found while writing the M11 draft test, not changed in Phase 2.
- **Evidence:** `App.tsx` `login()` (about line 196); `__tests__/smoke/M_draft_persistence.test.tsx` M11 pins it (the Settings profile card reads "Lina Haddad" before logout and "Maya Al-Salem" after).
- **Status: RESOLVED** (Phase 3 group A, Amr's decision on 2026-12-02, option (a)): `login()` no longer sets the display name. Sign-up completion still sets it (`OtpView`, spec UC-ER-01, test A13). A name typed on Sign up and then not completed no longer renames the user at login (new test Q5); M11 was updated for this.
- **Target phase:** Phase 3, group A (done).
- **Priority:** Low on its own; the group is High (DI-01).

## DI-27: Driver application is smaller than the spec

- **Description:** The spec requires three documents (driving licence, vehicle licence, car insurance) with licence expiry dates, plus the plate number, colour and seat capacity (FR01, UC-ER-15). The prototype's Driver apply screen has two documents, no expiry dates, and only the vehicle make, year and type. `REQUIRED_DOCUMENT_COUNT` is 2. This is also why seat validation (DI-21 #2) cannot yet use the spec rule of 1 to capacity minus 1 (FR14): there is no capacity field.
- **Evidence:** `src/constants.ts` (`REQUIRED_DOCUMENT_COUNT`), `src/screens/driver/DriverApplyScreen.tsx`, `validateDriverApplication` in `src/validation.ts`; project specification (EcoRide_x4.docx).
- **Target phase:** backend integration (a spec gap, not Phase 3 scope: it would add fields and a document, which is a new feature).
- **Status (Phase 5, 2026-12-12): CLOSED.** The form has the plate, model, colour, type, seats (2-9), three documents (photo or PDF) with the two expiry dates and the terms, sent to the backend; the status, renewal and vehicle change are built. `REQUIRED_DOCUMENT_COUNT` is gone. Seat validation on the Create ride form (DI-21 #2) still waits for Phase 6.
- **Priority:** Medium (priority is Claude's suggestion).

## DI-28: Top-up has no CliQ reference number or transfer time

- **Description:** The spec requires the CliQ reference number and the transfer time for a top-up request (FR03). The prototype has only the amount and an evidence control (a screenshot placeholder).
- **Evidence:** `src/screens/shared/WalletScreen.tsx`, `validateTopUp` in `src/validation.ts`; project specification (EcoRide_x4.docx).
- **Target phase:** backend integration (a spec gap, not Phase 3 scope: new fields are a new feature).
- **Priority:** Medium (priority is Claude's suggestion).
- **Status: RESOLVED** (integration Phase 4, 2026-12-12): the top-up form has the amount (1.00 to 500.00), the CliQ reference, the transfer time (system date and time dialogs, not in the future) and the proof screenshot, sent as a multipart form; the withdrawal form asks for the full legal name and the CliQ alias.

## DI-29: Logout resets the role, but the spec says login opens the last-used mode

- **Description:** Spec UC-ER-02 says login opens the home screen in the last used mode (passenger or driver). Logout currently resets the role to passenger (`resetSession`, test H6), and nothing is stored between sessions, so the next login always opens the passenger Home. Remembering the mode needs persistence or a backend. See DI-11 (the login branch is kept for this reason).
- **Evidence:** `src/state/SessionContext.tsx` (`resetSession`), `src/screens/auth/LoginView.tsx`, test `H6`; project specification (EcoRide_x4.docx).
- **Target phase:** backend integration (needs storage or a backend; not Phase 3 scope).
- **Priority:** Low (priority is Claude's suggestion).
- **Status: RESOLVED** (integration Phase 1, 2026-12-12): the login answer and `GET /me` carry `user.lastMode`; login and the session restored at startup open Driver home or Home from it. Tests R1-R5 pin it (they now drive the real `App` against the mock backend).

## DI-30: `"types": ["node"]` in a React Native app

- **Description:** `tsconfig.json` lists the Node types so `process.env.EXPO_PUBLIC_API_BASE_URL` in `src/services/ecoRideApi.ts` compiles. Without it `tsc` fails with TS2591 (`Cannot find name 'process'`). It also makes Node-only names type-check in app code where they would fail at run time. Nothing in `src` uses them today.
- **Evidence:** `tsconfig.json`; removing the line was tried in Phase 5 and `npm run typecheck` failed on `ecoRideApi.ts:10`.
- **Options when revisited:** declare only `process.env` in one small `.d.ts` (no Node types), or use Expo's env typing, then drop `"types"`.
- **Target phase:** backend integration, when `ecoRideApi.ts` becomes a real client and its typing is rewritten anyway.
- **Priority:** Low.
- **Status: RESOLVED** (integration Phase 1): `"types": []` in `tsconfig.json`, and `src/env.d.ts` declares only `process.env.EXPO_PUBLIC_API_BASE_URL` (read by `src/api/client.ts`). `npm run typecheck` passes.

## DI-31: two `eslint-disable-next-line` lines

- **Description:** `eslint-config-expo` includes two React-Compiler-style rules from `eslint-plugin-react-hooks` v7. Each fires once, and each line is silenced with a comment that gives the reason:
  - `useOtpTimer` (`src/hooks.ts`) (`react-hooks/set-state-in-effect`): `restart()` runs inside the effect each time the OTP screen becomes active. Tests P1-P4 pin that the countdowns restart on re-entry, so the code was not changed.
  - `src/state/AppStateContext.tsx` (`react-hooks/preserve-manual-memoization`): one `useMemo` over all the app states; the rule cannot follow a value object that wide. The types still check the keys against `initialState.ts`, and the perf budgets (`npm run perf`) catch a broken memo.
- **Why not fixed now:** both are behavior-neutral lint opinions on code whose behavior is pinned by tests; fixing them means restructuring timer or state code in a phase that promised no behavior change.
- **Revisit when:** the app adopts the React Compiler (the rules then matter), when `useOtpTimer` or the OTP flow changes (derive the countdown from a start time instead of resetting state in an effect), or when `AppStateContext` is split (DI-25 was closed as not justified; reopen it only if the state grows).
- **Target phase:** none scheduled; revisit with the OTP/backend integration.
- **Priority:** Low.

## DI-32: screen elements that nothing supports

- **Description:** neither the backend nor X4 has: the e-mail field (Profile), the two-factor switch and "Active sessions" (Security), "Vehicle year" (driver application), the "Safety" support category (X4 has an SOS button instead).
- **Decision:** D4 in [INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md): remove them; Active sessions becomes "Log out on all devices", Vehicle year becomes plate, colour and seat capacity, Safety becomes the backend's 5 categories plus SOS.
- **Target phase:** integration Phases 3 (profile, security), 5 (driver application), 11 (support).
- **Priority:** Medium.

## DI-33: no notification list on the server

- **Description:** notifications exist only as socket events and pushes; there is no `/notifications` route, so a list cannot be loaded after a restart.
- **Decision:** D7: the session's notifications in memory (built in Phase 2: `NotificationsContext`). The "needs action" items (pending ratings, unpaid fares, pending requests) are added by the phases that have those screens.
- **Target phase:** integration Phase 2 (done).
- **Status: RESOLVED by design.** Kept in memory, newest first, at most 100; the list is empty after a restart or another user's sign-in. X4 row H4 records this.
- **Priority:** Low.

## DI-34: what Expo Go cannot do

- **Description:** `getDevicePushTokenAsync` (the native FCM token the backend needs) does not work in Expo Go on Android, and push on iOS needs a paid Apple account. Background location is limited in Expo Go, and `POST /rides/{id}/start` requires `backgroundLocationGranted: true`.
- **Decision:** push: none (owner, 2026-12-19, backend decision F59; Phase 13 cancelled), so the FCM limit no longer matters. Background location is proven first in Expo Go in Phase 9, with the same development build as the fallback.
- **Target phase:** integration Phase 9.
- **Priority:** Medium.

## DI-35: Change password from Security is still a preview

- **Description:** Security > Change password still opens the reset-by-code flow (DI-01 design) and only previews the result. Making it real with `/auth/password/reset` would end the signed-in session (a reset revokes every token), which is not what the user asked for.
- **Decision:** D3: `POST /me/password` with the current and the new password, staying signed in (F51). The logged-out "Forgot password?" flow is already real.
- **Target phase:** integration Phase 3.
- **Priority:** Medium.
- **Status: RESOLVED** (integration Phase 3): see DI-01.



## DI-36: pull to refresh on the Wallet is not verified

- **Description:** `PageScroll` has an `onRefresh` (a `RefreshControl`) and the Wallet uses it to reload the balances and the ledger. Jest cannot pull a scroll view down, and the Phase 4 device check skipped it. The reload caused by a money notification is tested.
- **Plan:** verify it in the Phase 5 device check: open the Wallet, have Finance approve a top-up through the API with the socket not delivering (or simply change the balance), swipe down, and see the numbers update. Close this item or open a fix.
- **Target phase:** integration Phase 5 (device check).
- **Priority:** Low.
- **Status (Phase 5, 2026-12-12): CLOSED.** Verified on the Android emulator: a swipe down on the open Wallet sent a new `GET /wallet` (the request count went from 2 to 3).

## DI-37: map tiles are blocked by OpenStreetMap on the device

- **Status: CLOSED (2026-12-13).** The owner chose the backend tile proxy (backend B30, F53); the app's map loads its tiles from `GET /api/v1/geo/tiles/{z}/{x}/{y}.png`.

- **Description:** D6 chose OpenStreetMap tiles. On the Android emulator (Phase 6) `tile.openstreetmap.org` answers the app with its "access blocked: tile usage policy" image: its policy needs an identifying User-Agent, and the map component (`react-native-maps` `UrlTile`, Google Maps SDK on Android) sends none and cannot be given one. The route line, the pins, the addresses and the distance are all drawn correctly over a map whose tiles show the block image. CARTO's free tiles now need an API key too.
- **Options (owner decides):** (1) a tile proxy route in the backend that fetches OSM tiles with a proper User-Agent and a cache (a backend change, and OSM's policy still limits heavy use); (2) tiles served from the Docker maps stack we already run for Jordan (needs a raster tile server, about the same effort as Nominatim and OSRM, no outside dependency, works offline in the demo); (3) a keyed provider with a free tier (MapTiler, Stadia). The app only needs the address: `EXPO_PUBLIC_MAP_TILES_URL`.
- **Target phase:** the owner deferred the decision to Phase 9 (2026-12-13), the first phase that depends on the map; every map screen is affected, none is broken.
- **Priority:** Medium (the demo map looks wrong until it is decided).
