# Device checks

Everything that must be checked on a phone or an emulator because Jest cannot (layout, keyboards, hardware Back, screen readers, startup and speed). The former device files are joined here: the integration final pass first, then the combined final pass of the refactoring, then the running list and the Android checklist. The integration phases record their own device checks in [INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md).

## Passenger UI rework (2026-12-17)

The passenger screens of [PASSENGER_UI_PLAN.md](Archive/PASSENGER_UI_PLAN.md). **Android emulator (Pixel 8, Expo Go, the agent)**, English, against the backend on `ecoride_test` with the real OSRM and Nominatim: done for the rows marked pass. The other columns are for the owner and a teammate. The older rows below that name the Rides or Map tab, the greeting or Ride history describe the app before this rework.

| # | Flow | Emulator EN | Emulator AR | iPhone | Notes |
|---|---|---|---|---|---|
| PU1 | Home: the balance, the pill-shaped green Find a ride button, My bookings; no greeting; tabs Home, Messages, Activity, Settings | pass | | | |
| PU2 | Find a ride: the pick-up on the full-screen map in green (the address of the center, Confirm waits for it), then the drop-off (the place search found University of Jordan) | pass | | | the emulator needs a second tap on Confirm when the address arrives late |
| PU3 | Find a ride screen: both pins and the road route, "Your trip: 10.5 km · 14 min", the day, Search rides, "No rides found" for today | pass | | | |
| PU4 | Find a ride: the pick-up's edit icon opens the picker and Confirm returns to Find a ride with the results kept | pass | | | |
| PU5 | Messages: Drivers and Requests sections in green | pass | | | |
| PU6 | Activity: "Waiting for your rating" with a real pending rating, then "Your trips" | pass | | | |
| PU7 | A trip under way: its card on Home is tinted green with "Open the trip" | pass | | | Sara (`0791000003`) on board of the seeded ride in progress |
| PU8 | The wider search (F55): Abdali → Sweileh today has no exact ride; the seeded ride of tomorrow is offered under "Other rides close to your route" (1.2 km from the pick-up · 4.0 km from the drop-off); its details name where to board and get off | pass | | | the request itself is covered by the backend test b15 F55 and the smoke test C20 |

## Integration final pass (integration Phase 12, 2026-12-13)

The device pass of the connected app. **Android emulator (Pixel 8, Expo Go, the agent):** done for the rows below, against the backend on `ecoride_test`. **iPhone (the owner) and a physical Android phone (a teammate):** to do with this table; the rows of "Final device pass (Phase 6)" above that are still empty apply to the connected app unchanged (RTL, keyboards, hardware Back, screen readers, startup, the measurements D1 to D9).

| # | Flow | Emulator EN | Emulator AR | iPhone | Notes |
|---|---|---|---|---|---|
| P1 | Start with a stored session: the home of the last mode, read from the server (driver: wallet, ratings prompt, my rides) | pass | | | |
| P2 | Map tiles through the backend tile proxy (DI-37) | pass | | | OpenStreetMap tiles, the route line, the pins and the credit |
| P3 | Driver, ride in progress: the Map tab shows Active ride; the GPS asks for location ("all the time" opens Android's settings page, as Android requires) | pass | | | Expo Go: foreground only (DI-34) |
| P4 | (removed 2026-12-17: the app has no SOS button and no call-the-police shortcut) | n/a | | | |
| P5 | Help and support: a payment request with an image from Downloads: "Request #8 received", listed under My requests, TICKET_RECEIVED in the bell | pass | | | SF6 |
| P6 | Open the request; Support resolves it (admin API): Resolved and the answer appear without leaving the screen | pass | | | SF7 |
| P7 | Help and support and My requests in Arabic: mirrored layout, the categories and the statuses translated | | pass | | |
| P8 | Switch role from Settings, then back: the drafts of the support form are kept; passenger light green, driver teal | pass | pass | | rule 13 |
| P9 | Language switch and back: the screens follow at once | pass | pass | | |
| P10 | The whole trip on a device (start, the passenger's live map, arrived, on board, drop-off, pay, rate) | | | | Needs a GPS fix: run on a phone (the emulator gives none in Expo Go); `live/tools/shift-ride.cjs` moves a seed ride into its start window. The same flow passes end to end in `live/journeys.test.ts` |
| P11 | Share trip (passenger, accepted booking): the share sheet with the driver, vehicle, plate, route and arrival | pass | | | SF5 is automated. Android emulator 2026-12-19: the system sheet showed driver, vehicle, plate, route and expected arrival |
| P12 | Pull to refresh on the Wallet (DI-36) | pass | | | Android emulator 2026-12-19: balance changed in the database to 11.90, the screen kept 10.90 until a pull down, then showed 11.90 |

**Found in this pass:** nothing failing. One point for the owner (proposed, not done): the role can be switched while the driver's ride is in progress; the ride continues on the server, but the driver no longer sees the Active ride screen until they switch back. A confirmation before switching during a ride would avoid a mistaken tap.

## Final device pass (Phase 6)

> **Closed on 2026-12-12 with the Android emulator results below.** The demo screens this pass tests are being replaced by the backend integration ([INTEGRATION_ROADMAP.md](INTEGRATION_ROADMAP.md), decision D9). The rows still empty here are run on the real app in Phase 12 of that roadmap.

One combined checklist for the manual run that Jest cannot do: layout, keyboards, hardware Back, screen readers, startup and speed. It joins the iPhone list in [DEVICE_CHECKS.md](DEVICE_CHECKS.md), the Android list in [DEVICE_CHECKS.md](DEVICE_CHECKS.md) and the Phase 4 measurements D1 to D9. Those two files stay as the sources; this one is the form to fill in. It is run **once, on the final commit**, after `expo@~58.1.0` was installed, so it covers the final dependencies.

- **iPhone (Amr):** Part 0, Part A, Part R, Part I, Part J, Part D.
- **Android phone (teammate):** Part 0, Part B, Part R, Part I, Part J, Part D, ideally on a low-end phone.

Result symbols: `P` pass, `F` fail, `-` not applicable. Put anything odd in Notes and take a screenshot of anything that looks wrong. Every `F` becomes a fix task: a test first where one is possible, one commit, and the UI parity golden stays unchanged unless the change is approved.

**Android columns filled from: Android emulator (Pixel 8, sdk_gphone64_x86_64, Android 17, API 37), Expo Go 58.0.6, commit cccec11. This is not a physical phone.** Part A results for Android are in its Notes column.

### Part 0. Setup (both phones)

1. Check out the same commit as the computer. Record it: commit `__________` (`git log -1 --oneline`).
2. Install **Expo Go** from the App Store or Google Play and update it to the latest version (the app is on Expo SDK 58).
3. On the computer: `npm install`, then `npm start`. Phone and computer on the same Wi-Fi. iPhone: scan the QR code with the Camera app. Android: scan it inside Expo Go.
4. Record the phone model and the OS version: ______________________ . The Expo Go version: ______ .
5. Run every part **twice: English, then Arabic**. The language toggle is on the Login screen and in Settings > Language.
6. Demo rules: any phone number of 7+ characters and any password of 6+ characters logs in. Sign-up and password reset need a strong password (12+ characters with upper and lower case, a number and a symbol, for example `Abcdefgh1234!`). Any 5 digits pass the OTP. Nothing is sent anywhere.
7. To see the performance monitor (Part D): open the Expo Go developer menu (iPhone: shake; Android: shake or the notification shortcut) and choose **Show Performance Monitor**.

### Part A. iPhone only (Amr)

Run in English, then Arabic. IDs in brackets refer to [SMOKE_TEST_CHECKLIST.md](SMOKE_TEST_CHECKLIST.md).

| # | Check | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| A1 | Sign-up with a weak password (`secret1`), then with `Abcdefgh1234!`. Then Login with a 6-character password and with an all-space password (A4, A7, A19) | The weak one shows the notice that names the 12+ rule and the screen stays; the strong one reaches OTP; the placeholder reads "12+ characters". Login accepts 6 characters and rejects the all-space password |  |  | Android emulator: EN P, AR P. Weak sign-up password shows the 12+ notice; strong one reaches OTP; Login takes 6 characters and rejects all spaces |
| A2 | Change password from Settings > Password & security (D11) | Save returns to **Security** with the notice; Back on Security goes to Settings; role, name and chat are unchanged; the Back arrow from the new-password step returns to Security |  |  | Android emulator: EN P, AR P. On-screen Back on the new-password step and Save both return to Security; role, name and chat unchanged |
| A3 | Forgot password from Login (A17, B5). Type a name on Sign up, go back, then log in (A13) | Forgot password ends on Login. Logging in does not rename the user; completing sign-up shows the entered name |  |  | Android emulator: EN P, AR P. Forgot password ends on Login; logging in does not rename; sign-up shows the typed name |
| A4 | Wallet top-up (D2, D3): `10` and `10.5`, then `0`, `-5` and text | `10` and `10.5` work; the others show "Enter a valid amount." / "أدخل مبلغاً صحيحاً." **Note which characters the decimal keypad offers** |  |  | Android emulator: EN P, AR P. 10 and 10.5 accepted; 0, -5, abc rejected. Keypad offers 0-9 , . - space (comma not typed) |
| A5 | Driver: Create a ride, seats (E4 to E6): blank, `0`, `abc`, then `1` and `3` | The first three show "Enter the number of seats (1 or more)." and the Arabic text; `1` and `3` work |  |  | Android emulator: EN P, AR P. blank, 0, abc rejected; 1 and 3 accepted |
| A6 | Driver application documents (E14, E15): add the same document twice, then the other one | The counter shows 1/2 after the same document twice, and 2/2 after the other |  |  | Android emulator: EN P, AR P. 1/2 after the same document twice, 2/2 after the other |
| A7 | Driver: Requests (E7) | The driver's Home tab is highlighted on Passenger requests; tapping it opens Driver home |  |  | Android emulator: EN P, AR P. Home tab highlighted on Requests; tapping it opens Driver home |
| A8 | **VoiceOver** on the logout dialog (H7): Settings > Log out, swipe through the items, then Cancel | Only the dialog's items are reachable; after Cancel everything is reachable again | | | |
| A9 | **VoiceOver** on the vehicle pills (Settings > Apply to drive) (E17) | Electric and Hybrid are announced as radio buttons with the selected one marked | | | |
| A10 | **Password manager (new in Phase 5).** Tap the password field on Sign up, and the two new-password fields on the reset step. Then the password field on Login | On Sign up and reset, iOS may offer **Strong Password** for the new-password fields. On Login it may offer a saved password; Expo Go has no associated domain, so absence at Login is not a failure. **Record what iOS offers on each field** | | | |
| A11 | Icons after the Phase 4 change and the Expo update (D8): look at every screen reachable from the tab bar and from Settings | No empty squares or missing icons anywhere |  |  | Android emulator: EN P, AR P. No missing icons on any screen visited |
| A12 | Language kept across logout (H): switch to Arabic, log out | Login opens in Arabic |  |  | Android emulator: EN -, AR P. Login opens in Arabic after logging out in Arabic |

### Part B. Android only (teammate)

The steps are the same as in [DEVICE_CHECKS.md](DEVICE_CHECKS.md) (DI-20), repeated here so there is one form. Run every row in English, then Arabic.

#### B1. Hardware Back key (the Back button or gesture)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 1.1 | On Login, press Back | The app closes (leaves to the home screen) | P | P |  |
| 1.2 | Login > Sign up, press Back | Login | P | P |  |
| 1.3 | Sign up > OTP, press Back | Sign up | P | P |  |
| 1.4 | Login > Forgot password, press Back | Login | P | P |  |
| 1.5 | Forgot > OTP, press Back | Forgot (phone step) | P | P |  |
| 1.6 | Login > Forgot password > OTP > Verify (new-password step), press Back | **Login, never Home** | P | P | Goes to Login |
| 1.7 | Log in. On Home, Rides, Map and Settings (the root screens), press Back | The app closes | P | P | Home, Rides, Map, Settings all close the app |
| 1.8 | Settings > Help & support (or Wallet, History, Profile), press Back | Back to Settings; the app stays open | P | P | Wallet, History, Profile, Support |
| 1.9 | Settings > Log out (dialog open), press Back | The dialog closes; still on Settings | P | P |  |
| 1.10 | Log in. Settings > Password & security > Change password > Continue > OTP > Verify (new-password step), press Back | **Security** (not Login). Press Back again: Settings | P | P |  |
| 1.11 | Same path, but Save a strong new password (twice) | **Security** with a notice "Password reset previewed"; you are still signed in. Back: Settings | P | P | The preview notice is in English in the Arabic UI |

#### B2. Keyboard in the auth screens and the Wallet

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 2.1 | Login: tap the phone field, then the password field | Each field stays visible above the keyboard | P | P |  |
| 2.2 | Sign up: tap each of the three fields in turn | Each field stays visible above the keyboard | P | P |  |
| 2.3 | Login: tap a field to open the keyboard, then tap **Sign up** | Sign up opens. **Note whether the keyboard closes or stays open** | P | P | Sign up is under the keyboard until the screen is scrolled; scrolling works; tapping it closes the keyboard |
| 2.4 | Sign up: fill the form, **Continue**, then on OTP tap the 5 boxes | The number keyboard opens; typed digits fill the boxes left to right | P | P | Number keypad; digits fill left to right |
| 2.5 | OTP > Back > Sign up > Continue | OTP opens again; the timers restart at 60s and 5:00; the code is empty | P | P | Timers restart, code empty |
| 2.6 | Forgot password: phone > Continue > OTP > Verify | The two new-password fields stay visible above the keyboard | P | P |  |
| 2.7 | Log in. Wallet > tap the Amount field | The decimal keypad opens. Type `10.5`, tap "Add transfer evidence", then "Preview top-up request": the preview notice appears. **Note which characters the keypad offers** (a comma or other digits would be rejected as an invalid amount). Type `abc` if the keypad allows letters: "Enter a valid amount." | P | P | Decimal keypad: 0-9 , . - space |

#### B3. Logout dialog and TalkBack

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 3.1 | Settings > Log out | A confirmation dialog appears over the screen | P | P |  |
| 3.2 | Cancel | The dialog closes | P | P |  |
| 3.3 | Log out > confirm | Login; the language is kept | P | P |  |
| 3.4 | Turn **TalkBack** on (Settings > Accessibility). Open the Log out dialog and swipe through the items | Only the dialog's items can be reached (title, text, Log out, Cancel), **not the Settings rows behind it** | - | - | Needs a physical device: TalkBack starts on the emulator but its focus could not be driven with adb. With the dialog open the UI tree held only dialog items |
| 3.5 | TalkBack on: Settings > Apply to drive, move over the vehicle pills | Electric and Hybrid are announced as radio buttons with the selected one marked | - | - | Needs a physical device for speech. The pills are exposed as RadioButton with the selected one marked (EN and AR) |

#### B4. Password autofill (new in Phase 5)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 4.1 | Tap the password field on Sign up, and the two new-password fields on the reset step | Android may offer to suggest a password (Google or the phone's password manager) for the new-password fields. **Record what is offered** | - | - | Recorded: nothing offered (no saved passwords or account on the emulator) |
| 4.2 | Tap the password field on Login | It may offer a saved password. **Record what is offered**; absence is not a failure | - | - | Recorded: nothing offered |

### Part R. Regression walk (both phones)

A fast walk through the main flows, in English and in Arabic. It is a sample of sections A to H of [SMOKE_TEST_CHECKLIST.md](SMOKE_TEST_CHECKLIST.md); the automated suite already covers the exact steps, so here you are looking for what only a phone shows (layout, taps, keyboards, animation).

| # | Walk | Expected | iPhone EN | iPhone AR | Android EN | Android AR | Notes |
|---|---|---|---|---|---|---|---|
| R1 | Sign up > OTP > Home (A) | Reaches Home with the name you typed |  |  | P | P |  |
| R2 | Log in > Home > search a ride > ride details > Booking preview (C) | Every screen opens; the preview notice shows |  |  | P | P |  |
| R3 | Open the four tabs (Home, Rides, Map, Settings), then Alerts (the bell) and History (from Settings) (G) | Each screen opens; the tab bar highlights the right tab |  |  | P | P |  |
| R4 | Wallet > top-up preview; Profile > edit; Support > send; Security (D) | Notices appear; nothing is sent |  |  | P | P |  |
| R5 | Settings > switch to Driver > Driver home > Create a ride > Requests (E) | Driver screens open; the driver's tab bar shows |  |  | P | P |  |
| R6 | Chat: send a message, type a long one (F) | The bubble appears on the correct side; the character limit holds |  |  | P | P | Limit holds at 1000/1000 |
| R7 | Log out and log in again (H) | Everything typed before is cleared; the language is kept |  |  | P | P | Typed text cleared, language kept |

### Part I. Arabic layout (both phones)

Switch to Arabic and check each item. Correct means mirrored **once**. Android right-to-left has never been checked on a device.

| # | What to check | Correct RTL looks like | iPhone | Android | Notes |
|---|---|---|---|---|---|
| I1 | Header: back arrow position | Arrow on the right, bell on the left |  | P |  |
| I2 | Bottom tab bar order | First tab (Home) on the right |  | P |  |
| I3 | Home greeting row | Greeting on the right, bell on the left |  | P |  |
| I4 | Ride card: avatar and chip | Avatar on the right, chip on the left |  | P |  |
| I5 | Settings row: icon, text, chevron | Icon on the right, chevron (pointing left) on the left |  | P |  |
| I6 | Auth header: title and back arrow | Title right-aligned, back arrow on the right |  | P |  |
| I7 | Form fields: text alignment and placeholder | Right-aligned |  | P |  |
| I8 | Info rows and button rows inside scrolling screens | Label on the right, value on the left |  | P |  |
| I9 | Arabic text in rows (the Home booking rating line, a driver ride line) | Right-aligned |  | P |  |
| I10 | Chat bubbles | Mine on the left, the other person's on the right |  | P | The send arrow icon is not mirrored |

Also check that numbers and names keep their order inside Arabic text (for example `12.50 JOD`, `+962 ...`, `Alex M.`).

### Part J. Startup and stability (both phones)

| # | Steps | Expected | iPhone | Android | Notes |
|---|---|---|---|---|---|
| J1 | Close Expo Go completely and open the app again (cold start) | No red screen or crash; icons appear (note if they pop in late) |  | P | 3 timed cold starts: no red screen, icons present |
| J2 | Rotate the phone, send the app to the background, return | State is kept; no crash |  | P | Orientation is locked to portrait; text kept after background and return |
| J3 | Focus fields in the lower half of each form (Wallet amount, Support description, Create a ride, Driver apply) | The field stays visible above the keyboard |  | P | Wallet, Support, Create a ride, Driver apply, Chat (EN and AR) |

### Part D. Measurements only a device can give (both phones)

Ideally one low-end Android phone as well as the iPhone. The method is described in [REFACTORING_HISTORY.md](REFACTORING_HISTORY.md). Numbers on a phone running Expo Go (development mode) are slower than a release build: compare screens with each other, not with a store app.

| # | What to do | What to record | iPhone | Android | Notes |
|---|---|---|---|---|---|
| D1 | Cold start: close Expo Go, open the app, and time (stopwatch) from the first tap to a usable Login screen. Then a warm start: switch away and back. Three runs each | Seconds, cold and warm |  | cold 16.6 / 29.0 / 19.4 s; warm 1.7 / 4.9 / 2.9 s | emulator, relative only; Expo Go development mode, about 1 s timing resolution |
| D2 | Cold start: watch when the icons appear on the first screen | Appear with the screen / pop in late |  | with the screen | emulator, relative only |
| D3 | Type fast in the longest forms: Sign up (full name), Create a ride, Driver apply, Support description | Smooth / slight lag / clearly laggy; the longest form |  | not judged | emulator, relative only; injected typing lost the tail of some strings, also once in a native Android field, so check by hand on a phone |
| D4 | With the performance monitor on, switch tabs and open screens back and forth for 30 seconds | Lowest JS and UI frame rate seen |  | lowest seen: JS 32 fps, UI 58 fps | emulator, relative only; 68 tab switches in 32 s, 4 samples |
| D5 | Open the OTP screen and leave it for one full minute with the monitor on | JS frame rate while the timers tick |  | JS 54-60 fps, UI 54-59 fps | emulator, relative only; 3 samples |
| D6 | Chat: send messages to reach 50 (and 200 if you have the patience); type and scroll | Smooth / slight lag / clearly laggy, at 50 and at 200 |  | 50 of 50 messages added; smoothness not judged | emulator, relative only; 200 not run |
| D7 | Installed app size and over-the-air update size | **Not measured on a build** (decided: no EAS). The Android export is 2.00 MB and is the proxy | - | - | |
| D8 | Look at every screen: tabs, Settings, Wallet, Chat, ride details, driver screens | Every icon shows; no empty squares or missing glyphs |  | all icons show | emulator |
| D9 | Open the heaviest screens: Home, Settings, searched Rides, the logout dialog | Open without a visible delay (note the screen and the phone if there is one) |  | searched Rides, Settings, Home, logout dialog all drawn within 0.9 s | emulator, relative only |

### Results

- iPhone model and iOS version: ______________  Expo Go: ______
- Android model and version: Android emulator (Pixel 8, sdk_gphone64_x86_64, Android 17, API 37)  Expo Go: 58.0.6
- Failures (ID, a short note, screenshots): Android emulator: no checklist row failed. One bug outside these rows (smoke checklist A11): on the OTP screen "Resend code" shows twice once the resend timer reaches 0 (EN `OTP-resend_EN.png`, AR `OTP-resend_AR.png`).
- Anything surprising that is not on this list: Android emulator: preview notices stay in English in the Arabic UI; the chat send arrow is not mirrored; "1 local messages".
- Date of the run and the commit tested: Android emulator, 2026-12-02 to 2026-12-03, cccec11

## Device checks (running list)

**The form to fill in for the final run is [DEVICE_CHECKS.md](DEVICE_CHECKS.md)**: it joins this list, [DEVICE_CHECKS.md](DEVICE_CHECKS.md) and the Phase 5 and 6 additions (password manager, icons after the Expo update). This file stays as the source of the checks and their origins.

**Decision (Amr, 2026-12-02): every manual device check is deferred to ONE final pass in Phase 6.** Jest cannot judge layout, startup, keyboards, hardware Back or screen readers, so this list is the only place those checks are tracked. Add an item here whenever something can only be checked on a device. Tick items off in the Phase 6 pass.

### Phase 3 Definition of Done (as amended)

- Every Phase 3 item is fixed, kept and pinned, or moved with approval (DI-23, DI-21 #1 to #4, DI-09, DI-08, DI-10, DI-01, DI-26 fixed; DI-11 kept and pinned; DI-17 moved to Phase 5; DI-27 to DI-29 recorded as spec gaps).
- Every changed test was listed with its reason, task by task.
- The parity golden changed only for the four approved updates (8 of 50 entries: `driver-apply`, `requests`, `logout-dialog`, `signup`, each in English and Arabic).
- Typecheck, Android export and the smoke suite are green, and each commit passes on its own from a cold cache.
- The docs are current. No new dependencies, no redesign, no new features.
- **Device checks deferred to Phase 6 by decision** (this list).

### A. iPhone (Amr), final pass in Phase 6

Run in English, then Arabic. IDs refer to [SMOKE_TEST_CHECKLIST.md](SMOKE_TEST_CHECKLIST.md).

| # | Check | Origin |
|---|---|---|
| A1 | Sign-up with a weak password (`secret1`): the notice names the 12+ rule and the screen stays; with `Abcdefgh1234!` it reaches OTP; the placeholder reads "12+ characters". Login still accepts 6 characters (A4) and rejects an all-space password. (A7, A19) | DI-10, DI-21 #4 |
| A2 | Change password from Security (D11): Save returns to **Security** with the notice; Back on Security goes to Settings; role, name and chat unchanged; the Back arrow from the new-password step returns to Security | DI-01 |
| A3 | Forgot password from Login still ends on Login (A17, B5). A name typed on Sign up and then logging in does not rename the user; completing sign-up shows the entered name (A13) | DI-26 |
| A4 | Top-up (D2, D3): `10` and `10.5` work; `0`, `-5` or text shows "Enter a valid amount." / "أدخل مبلغاً صحيحاً."; note which characters the decimal keypad offers | DI-21 #1 |
| A5 | Seats (E4 to E6): blank, `0` or `abc` shows "Enter the number of seats (1 or more)." and the Arabic text; `1` and `3` work | DI-21 #2 |
| A6 | Documents (E14, E15): the same document twice shows 1/2; the other one makes 2/2 | DI-21 #3 |
| A7 | Requests tab (E7): the driver's Home tab is highlighted on Passenger requests, and tapping it opens Driver home | DI-09 |
| A8 | VoiceOver on the logout dialog (H7): only the dialog's items are reachable; after Cancel everything is reachable again | DI-08 |
| A9 | VoiceOver on the vehicle pills (Settings > Apply to drive): Electric and Hybrid are announced as radio buttons with the selected one marked (E17) | DI-23 |
| A10 | Regression pass A to H, the Arabic layout I1 to I10 and J1 to J3 | Phase 3 |

### B. Android phone (teammate), final pass in Phase 6

The whole of [DEVICE_CHECKS.md](DEVICE_CHECKS.md) (DI-20): hardware Back (1.1 to 1.11, including the Change-password path), the auth and Wallet keyboards (2.1 to 2.7), the logout dialog with TalkBack (3.1 to 3.4), the Arabic layout I1 to I10 (Android RTL has never been checked on a device: DI-05, DI-06, DI-18), and J1 to J3.

### C. Open observations that need a device

- The top-up amount accepts `0-9` and `.` only: a keypad that offers a comma or other digits would be rejected as invalid (A4 above, Android 2.7).
- The AuthScreen split recreates the inputs when moving between Login, Sign up, OTP and Forgot. Checked on the iPhone in Phase 2F (keyboard behavior); the Android keyboard behavior is Android 2.3.
- Jest only checks the accessibility props of the logout dialog; it cannot run VoiceOver or TalkBack (A8, Android 3.4).

### D. Phase 4 (approved): measurements only a device can give

Measurements that only a device can give, to be taken in the Phase 6 pass (Hermes, a real phone, ideally one low-end Android phone as well as the iPhone):

| # | What | Why |
|---|---|---|
| D1 | Cold start to the first usable screen, and warm start | startup cost, Hermes parse and run |
| D2 | When the icons appear on the first screen (font load) | the icon font is loaded on first use (only Ionicons is bundled now) |
| D3 | Typing speed and key-to-screen delay in the longest forms (Sign up, Create a ride, Driver apply, Support), on the low-end phone | per-keystroke render cost on real hardware |
| D4 | Jank while navigating between screens and switching tabs (the performance monitor, JS and UI frame rates) | transitions |
| D5 | The OTP screen for a full minute (JS frame rate while the timers tick) | 1 Hz re-render |
| D6 | Chat with 50 and 200 messages: typing and scrolling | the one list that grows |
| D7 | Installed app size and the size of an over-the-air update (needs a build; not possible in Expo Go) | the export is 2.00 MB instead of 5.83 MB after the icon change; confirm on a real build |
| D8 | Every icon on every screen still shows (during the iPhone regression pass and on Android): no empty squares or missing glyphs | the app now imports only the Ionicons font; Jest can only see the glyph characters, not the rendered font |
| D9 | The heaviest screens (Home, Settings, searched Rides, the logout dialog) open without a visible delay on the low-end phone | the mount-cost gate triggered on these in the test renderer and nothing safe could be changed (docs/REFACTORING_HISTORY.md) |

## EcoRide Android Checklist (DI-20)

A short run on a **physical Android phone** with Expo Go. The app was checked on an iPhone only; the automated tests are a simulation and cannot judge layout, keyboard or the hardware Back key. This list covers what only an Android device can show. The full list with every step is in [SMOKE_TEST_CHECKLIST.md](SMOKE_TEST_CHECKLIST.md); the IDs below are the same.

### Setup

1. Install **Expo Go** from the Play Store.
2. Put the phone on the same Wi-Fi as the computer that runs the project.
3. On the computer: `npm start`, then scan the QR code with Expo Go.
4. Write down the phone model and the Android version.
5. Run every part **twice**: English, then Arabic (the toggle is on the Login screen and in Settings > Language).

Demo rules: any phone of 7+ characters and any password of 6+ characters logs in. Sign up needs a strong password (12+ characters with upper and lower case, a number and a symbol, for example `Abcdefgh1234!`), the same rule as the password reset. Any 5 digits pass OTP. Nothing is sent anywhere.

Result column: `P` pass, `F` fail, `-` not applicable. Put anything odd in Notes, and take a screenshot of anything that looks wrong.

### Part 1. Hardware Back key (the Android Back button or gesture)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 1.1 | On Login, press Back | The app closes (leaves to the home screen) | | | |
| 1.2 | Login > Sign up, press Back | Login | | | |
| 1.3 | Sign up > OTP, press Back | Sign up | | | |
| 1.4 | Login > Forgot password, press Back | Login | | | |
| 1.5 | Forgot > OTP, press Back | Forgot (phone step) | | | |
| 1.6 | Login > Forgot password > OTP > Verify (new-password step), press Back | **Login, never Home** | | | |
| 1.7 | Log in. On Home, Messages, Activity and Settings (the root screens), press Back | The app closes | | | |
| 1.8 | Settings > Help & support (or Wallet, History, Profile), press Back | Back to Settings; the app stays open | | | |
| 1.9 | Settings > Log out (dialog open), press Back | The dialog closes; still on Settings | | | |
| 1.10 | Log in. Settings > Password & security > Change password > Continue > OTP > Verify (new-password step), press Back | **Security** (not Login). Press Back again: Settings | | | |
| 1.11 | Same path, but Save a strong new password (for example `Abcdefgh1234!`, twice) | **Security** with a notice "Password reset previewed"; you are still signed in. Back: Settings | | | |

### Part 2. Keyboard in the auth screens

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 2.1 | Login: tap the phone field, then the password field | Each field stays visible above the keyboard | | | |
| 2.2 | Sign up: tap each of the three fields in turn | Each field stays visible above the keyboard | | | |
| 2.3 | Login: tap a field to open the keyboard, then tap **Sign up** | Sign up opens. **Note whether the keyboard closes or stays open** | | | |
| 2.4 | Sign up: fill the form, **Continue**, then on OTP tap the 5 boxes | The number keyboard opens; typed digits fill the boxes left to right | | | |
| 2.5 | OTP > Back > Sign up > Continue | OTP opens again; the timers restart at 60s and 5:00; the code is empty | | | |
| 2.6 | Forgot password: phone > Continue > OTP > Verify | The two new-password fields stay visible above the keyboard | | | |
| 2.7 | Log in. Wallet > tap the Amount field | The decimal keypad opens. Type `10.5`, tap "Add transfer evidence", then "Preview top-up request": the preview notice appears. **Note which characters the keypad offers** (a comma or other digits would be rejected as an invalid amount). Type `abc` if the keypad allows letters: "Enter a valid amount." | | | |

### Part 3. Logout dialog

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| 3.1 | Settings > Log out | A confirmation dialog appears over the screen | | | |
| 3.2 | Cancel | The dialog closes | | | |
| 3.3 | Log out > confirm | Login; the language is kept | | | |
| 3.4 | Turn **TalkBack** on (Settings > Accessibility). Open the Log out dialog and swipe through the items | Only the dialog's items can be reached (title, text, Log out, Cancel), **not the Settings rows behind it** | | | |

### Part 4. Arabic layout (section I)

Switch to Arabic and check each item. Correct means mirrored **once**.

| # | What to check | Correct RTL looks like | Result | Notes |
|---|---|---|---|---|
| I1 | Header: back arrow position | Arrow on the right, bell on the left | | |
| I2 | Bottom tab bar order | First tab (Home) on the right | | |
| I3 | Home's Find a ride row | The search circle on the right, the arrow on the left | | |
| I4 | Ride card: avatar and chip | Avatar on the right, chip on the left | | |
| I5 | Settings row: icon, text, chevron | Icon on the right, chevron (pointing left) on the left | | |
| I6 | Auth header: title and back arrow | Title right-aligned, back arrow on the right | | |
| I7 | Form fields: text alignment and placeholder | Right-aligned | | |
| I8 | Info rows and button rows inside scrolling screens | Label on the right, value on the left | | |
| I9 | Arabic text in rows (the Home booking rating line, a driver ride line) | Right-aligned | | |
| I10 | Chat bubbles | Mine on the left, the other person's on the right | | |

Also check that numbers and names keep their order inside Arabic text (for example `12.50 JOD`, `+962 ...`, `Alex M.`).

### Part 5. Startup and stability (section J)

| # | Steps | Expected | Result | Notes |
|---|---|---|---|---|
| J1 | Close Expo Go completely and open the app again (cold start) | No red screen or crash; icons appear (note if they pop in late) | | |
| J2 | Rotate the phone, send the app to the background, return | State is kept; no crash | | |
| J3 | Focus fields in the lower half of each form (Wallet amount, Support description, Create a ride, Driver apply) | The field stays visible above the keyboard | | |

### Results

- Phone and Android version: ______________
- Failures (ID and a short note, with screenshots): 
- Anything surprising that is not on this list:

## Admin website and the app together (admin roadmap A9), 2026-12-18

Android emulator (Pixel_8) in Expo Go, signed in as the seed driver Layla Haddad, against the backend on `ecoride_test`. The admin
actions were sent to the same admin API the website calls (the website itself was driven in the automated browser tests, `code/admin/e2e/`),
and the app was watched live, without touching it. Not checked by hand: driver approval and ticket resolution (the automated tests check
the notification and the state the app reads), the push (FCM) delivery, and the iPhone.

| Row | What was done | Result |
|---|---|---|
| Top-up approval | Layla asked for 5.00 JOD; Finance approved it | The balance on Home went 12.65 → 17.65 JOD at once and the notification dot appeared |
| Force-cancel | Support force-cancelled Layla's available ride | The ride left "My rides" at once; the in-progress ride stayed |
| Maintenance broadcast | Super Admin announced maintenance 3 days ahead | The banner "Planned maintenance on 21 Dec 2026, 20:03 (Jordan time): ..." appeared on Home with Dismiss |
| Suspension | Support suspended Layla | The app went to the login screen at once with "Your session ended. Log in again." |
| Reinstatement | Support reinstated her | Done through the API (she can sign in again) |

Observation: after a suspension the sign-in screen shows the generic "Your session ended" text, not the reason or "your account is suspended".
The roadmap's Part C says "the sign-in screen with the reason". The notification (`ACCOUNT_SUSPENDED`) does arrive first; the app signs out
before showing it. Reported to the owner as a possible improvement (a mobile change), not changed.
**Fixed 2026-12-19 (owner's yes):** the app remembers that notification (`src/notifications/useStoppedAccount.ts`) and the sign-in screen after the refusal says "Your account was suspended: <reason>" (or "banned"). Smoke tests U2c and U2d; repeated on the Pixel 8 emulator on 2026-12-19: works after a fresh sign-in.

### Second hand pass (PENDING_WORK C5), 2026-12-19

Android emulator (Pixel_8) in Expo Go, backend on a freshly seeded `ecoride_test`. This time the admin actions were done **on the admin
website itself** (`npm run dev`, port 5173, driven in Chromium), and the phone was watched without touching it.

| Row | What was done on the website | What the phone showed |
|---|---|---|
| Driver approval | Verification approved Nour Saleh's application | Settings changed at once from "Driver application · Waiting for review" to "Driver profile · Approved driver" and a Switch role row appeared; bell: "Your driver application was approved" (opens Driver profile, valid until 1 Dec 2027, the date the website gave); Switch role opened the driver home with "Create new ride" |
| Vehicle change rejection | Verification rejected Omar Nasser's vehicle change ("The insurance is not valid") | The open Driver profile dropped the "waiting for review" box, kept the Toyota Prius and marked the two new documents Rejected; bell: "Your vehicle change was rejected: The insurance is not valid" |
| Ticket status | Nour sent request #7 from Help & support; Support put it On hold (with a reason) | The open Support request screen went Open → On hold; bell: "Your request #7 was updated" |
| Ticket resolution | Support resolved #7 with an answer | The same screen showed Resolved and the answer text; bell: "Your request #7 was resolved: ..." |
| Settings change (G1) | Super Admin changed Driver minimum balance 5.00 → 7.50 | The open Driver profile changed to "keep at least 7.50 JOD" in about 10 s, without signing in again |

All passed. Still not checked by hand: real push (FCM) delivery (needs C1) and an iPhone.
