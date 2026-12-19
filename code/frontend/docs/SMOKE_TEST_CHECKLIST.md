# EcoRide Smoke Test Checklist (Phase 0 baseline)

Run this on the **current** app (Phase 1 code, before any Phase 2 change) and record results. Re-run the full list after every Phase 2 sub-phase and compare to this baseline.

- Device / emulator: ______________  OS version: ______  Date: ______
- Start: `npm start`, open on Android (iOS if available). Run **every section twice**: English, then Arabic (switch language from the login screen or Settings → Language).
- Result column: `P` pass, `F` fail, `-` not applicable. Put anything unexpected in Notes. "Expected" is what the code does today, including known quirks. A quirk is not a failure at baseline, but record it.
- **Sign-in is real since integration Phase 1** (docs/INTEGRATION_ROADMAP.md). Run the backend on the test database (`DB_NAME=ecoride_test npm run dev` in `code/backend`; codes appear in its log) and set `EXPO_PUBLIC_API_BASE_URL` (README, Backend). Phones are Jordanian mobiles (`07XXXXXXXX`); a new password is 8-64 characters with a letter and a digit (for example `Passw0rd1`); seed accounts use `Test@1234` (for example `0791000003`). In Jest the backend is the mock route table. The other sections still describe demo screens until their integration phase.

## A. Authentication

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| A1 | Launch the app | Login screen on a green background, EcoRide brand, **language toggle visible at the bottom** | | | |
| A2 | Tap the language toggle on login | Whole screen switches language; text and fields right-aligned in Arabic; toggle label flips | | | |
| A3 | Login with empty fields | Notice: enter your Jordanian mobile number and your password; nothing is sent | | | |
| A4 | Login with a seed account (`0791000003`, `Test@1234`) | Home of the account's last mode; Settings shows the backend's name; the session is kept | | | |
| A5 | Log out (section H), return to login | Password field is empty | | | |
| A6 | Sign up with a 1-character name | Notice: enter your name, a Jordanian mobile and a valid password; nothing is sent | | | |
| A7 | Sign up with a valid name, a new `07` number and `Passw0rd1` | A code is sent (backend log); OTP screen | | | |
| A8 | OTP: type letters | Letters ignored; only digits appear | | | |
| A9 | OTP: Verify with fewer than 5 digits | Notice: enter the 5-digit code | | | |
| A10 | OTP: wait and watch the timers | "Resend available in Ns" counts down from the server's wait (60); "Code expires in 5:00" counts down | | | |
| A11 | OTP: at 0 seconds of resend | "Resend code" appears; tapping asks the server for a new code, restarts both timers and shows "A new code was sent" | | | |
| A12 | OTP: let expiry reach 0:00, then Verify | Notice that the code expired; no navigation | | | |
| A13 | OTP: enter the code from the backend log (sign-up) and Verify | Signed in; Home; the entered name is on Settings | | | |
| A13b | Resend while the server says "too soon" | The wait restarts from the server's seconds, with a notice | | | |
| A14 | Forgot password: empty phone, Continue | Notice: enter a valid Jordanian mobile number | | | |
| A15 | Forgot password: valid phone, Continue, a 5-digit code, Verify | A code is sent; "Set a new password" screen (the code is checked with the new password) | | | |
| A16 | New password without a digit, or a mismatched confirmation, Save | Notice about the rule (8-64, a letter and a digit) and matching; stays on screen | | | |
| A17 | New password `Abcdefgh1234!` twice, Save | Password reset on the server; Login with "Your password was changed" | | | |
| A18 | After A17, look at the login password field | Empty (not pre-filled with the new password) | | | |
| A19 | Sign up with a password without a digit (for example `secretpassword`) | Notice; stays on Sign up. The placeholder reads "8+ characters, a letter and a digit" | | | |
| A20 | Login with a wrong password | "Wrong phone number or password" with the attempts left before the lock | | | |
| A21 | Five wrong passwords | Sign-in locked: a code is sent and the OTP screen opens; the code unlocks sign-in and returns to Login | | | |
| A22 | Login to a suspended or banned account | The reason is shown; stays on Login | | | |
| A23 | Sign up with a registered phone | "Already registered. Log in instead"; stays on Sign up | | | |
| A24 | Sign-up OTP with a wrong code | "The code is wrong or has expired"; stays on OTP | | | |
| A25 | Reset with a wrong code | Back to the OTP step with the message, the code field empty | | | |
| A26 | Login with `+962 79 000 0000` | Accepted; sent as `+962790000000` | | | |
| A27 | Login without a connection (backend stopped) | "Cannot reach the EcoRide server"; stays on Login | | | |
| A28 | Log out | The server is told; the stored session is forgotten (reopening the app shows Login) | | | |

## B. Back behavior in auth (in-app arrow and Android hardware Back)

Test each with **both** the on-screen arrow and the Android Back button.

| # | From | Expected destination | Arrow | HW Back | Notes |
|---|---|---|---|---|---|
| B1 | Sign up | Login | | | |
| B2 | OTP (from sign up) | Sign up | | | |
| B3 | Forgot (phone step) | Login | | | |
| B4 | OTP (from forgot) | Forgot | | | |
| B5 | Forgot password **from Login**, new-password step (after OTP) | **Login, never Home** (the Change-password flow from Security returns to Security instead, D11) | | | |
| B6 | Login | Arrow: none. HW Back: leaves the app | | | |

## C. Passenger flow

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| C1 | Home | Balance, the Find a ride button, My bookings with their real states (Pending, Booked, On board), one bell icon; no greeting | | | |
| C2 | Home cards; the Messages tab | No chat button on Home. Messages: the accepted driver under Drivers, the pending request under Requests; a card opens the conversation | | | |
| C3 | Home with no booking | "You have no active bookings" | | | |
| C4 | Home: Open on a booking | The Booking screen; Back returns to Home | | | |
| C5 | Home: "Charge account"; the Activity tab | Wallet; Activity lists "Your trips" (no Ride history on Home or in Settings) | | | |
| C6 | Home: "Find a ride" | The pick-up on the full-screen map (green), then the drop-off, then Find a ride with both places and the road route (distance, time) | | | |
| C7 | The search steps: change a place, then Back | Tapping a place on Find a ride opens its picker and Confirm returns there; Back goes drop-off, pick-up, Home | | | |
| C8 | Find a ride: Search with a day | The matching rides: driver, rating, vehicle, departure, seats left, fare range | | | |
| C9 | Open a ride | Ride details: driver profile and reviews, vehicle, route, the map, seats, fare | | | |
| C10 | Ride details: switch Wallet / Cash | Selection highlights | | | |
| C11 | Ride details: "Request to join" | The pending Booking screen with the time left | | | |
| C12 | Booking: payment | The chosen method is selected | | | |
| C13 | Booking: "Open wallet", then Back | Wallet, then Booking | | | |
| C14 | Booking: "Back to Home" | Home | | | |
| C15 | Booking (accepted): "Open the trip map" | "Your trip": the ride has not started yet, with the driver; there is no Map tab | | | |
| C16 | (replaced by the real notifications: see section U below) | | | | |
| C17 | The Activity tab | The ended bookings from the server (section PY) | | | |
| C18 | Home with a trip under way | That booking's card is tinted and outlined in green with "Your trip is under way"; "Open the trip" opens the trip map | | | |
| C19 | Find a ride: no ride passes near both points | "No ride passes near both of your points that day", then the closest rides going your way in groups: passing near your pick-up, near your drop-off, other rides close to your route; each card says the walk at both ends (F55) | | | |
| C20 | Open a nearby ride, Request to join | "This ride does not pass right by you" with where you board and get off (named by the address lookup); the request is sent with those points | | | |
| C21 | Nothing goes your way in the next 7 days | "No ride goes your way in the next 7 days…" | | | |

## D. Wallet, profile, support, security, settings

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| D1 | Wallet: "Request withdrawal" | The withdrawal form opens (amount, full legal name, CliQ alias); see section W | | | |
| D2 | Wallet: "Send top-up request" with an empty form | Notice about the amount (1.00 to 500.00 JOD); nothing is sent | | | |
| D3 | Wallet: fill the top-up form (amount, reference, date and time, screenshot) and send | "Top-up request sent. It is waiting for review"; the request is in the activity list as waiting for review | | | |
| D4 | Settings → profile card | Personal information screen | | | |
| D5 | Profile: type a new name (do not Save), go Back, reopen | **The typed name is kept**, and nothing was sent | | | |
| D6 | Profile: type a new name, Save, go Back | "Profile updated"; Settings shows the new name (kept by the server) | | | |
| D7 | Support: description under 8 characters | Notice asks for details | | | |
| D8 | Support: pick a category, valid text, preview | Notice "Support request previewed" | | | |
| D9 | Security: look at the options | Change password, Log out on all devices and Delete account; no two-factor switch and no sessions list | | | |
| D10 | Security: "Log out on all devices", Cancel, then again and confirm | A confirmation first; confirming ends every session and opens Login with the notice | | | |
| D11 | Security: Change password: current, new, confirm, Save | The server changes it; **stays signed in** with the new token; back on **Security** with "Password changed"; role, name and chat survive | | | |
| D12 | Settings → Language row | Language flips; screen stays on Settings | | | |
| D13 | Settings → Location services | Not asked yet → a press asks (system dialogs); then Allowed; a refusal shows Blocked and a press opens the phone's settings | | | |
| D14 | Settings rows: Wallet, History, Notifications, Password & security, Help | Each opens the right screen | | | |

## E. Driver flow

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| E1 | Settings → "Switch role" | Driver home; the same four tabs as the passenger (Home / Messages / Activity / Settings), in teal | | | |
| E2 | Driver home | Available balance, create-ride button, the real upcoming rides (or "no upcoming rides") | | | |
| E3 | "Create new ride" | Step 1: choose the start on the map | | | |
| E7 | Driver home: "Manage requests" / "Manage" | Passenger requests; **the driver's Home tab is highlighted** (DI-09) | | | |
| E9 | Driver: Messages tab | Two sections: Passengers (the conversations) and Requests (cards like the passengers', with the count waiting; a card opens the chat with that passenger: the name, Accept / Reject on top, the messages and the message box below; messages work before the answer (backend F54)); tab bar visible; Driver home has no messages button | | | |
| E9b | Any date and time field (ride departure, CliQ transfer time) | A bottom sheet: the choice in large type, day chips and "Other date", the hour, the minute (quarters and ±1), a large AM / PM switch, Cancel / Confirm; the field shows "· 7:30 PM" | | | |
| E10 | Driver Activity tab | "Waiting for your rating" (when there are any), then "Rides you drove"; Settings has no Ride history row for the driver | | | |
| E12 | Settings → "Apply to drive" (a user who never applied) | Application form (section X has the rest) | | | |
| E16 | Switch role back to passenger | Passenger home | | | |

## F. Chat (integration Phase 8; automated in Jest, and checked on a device)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| F1 | Messages tab: the accepted driver | The conversation: the other person on top, the history, mine on one side and theirs on the other | | | |
| F2 | Send an empty or spaces-only message | Nothing is sent | | | |
| F3 | Send "hello" | It is sent trimmed, appears on my side, the draft is cleared | | | |
| F4 | Type or paste more than 1000 characters | The input stops at **1000 characters** (an emoji counts as one); the counter shows it | | | |
| F5 | The server refuses (too long, chat closed) | A message in words; a closed chat shows "Chat closed" | | | |
| F6 | The other person writes (through the API) | The message appears at once, once | | | |
| F7 | After the passenger boarded, or the booking ended | The history stays; "Chat closed" replaces the composer | | | |
| F8 | A chat of more than 100 messages | All are shown (read page by page) | | | |
| F9 | Driver: Messages tab | The accepted passengers; a row opens the conversation, Back returns to the list; with none it says so | | | |
| F10 | Lose the connection, then get it back | The missed messages are read again; the draft stays | | | |

## G. Notifications, tabs and screen transitions

For each screen, open it and press the on-screen back arrow, then the Android Back button. Fill in where you actually landed.

| # | Screen (how opened) | Expected Back destination | Arrow | HW Back |
|---|---|---|---|---|
| G1 | Ride details (from search) | Rides | | |
| G2 | Booking (from ride details) | Ride details | | |
| G3 | Wallet (from Home) | Home | | |
| G4 | Wallet (from Settings) | Settings | | |
| G5 | Notifications (from bell) | Previous screen | | |
| G6 | Search pick-up (from Home) | Home | | |
| G7 | Profile / Security / Support | Settings | | |
| G8 | Driver apply | Settings | | |
| G9 | Create ride | Driver home | | |
| G10 | Conversation (passenger, from Messages) | Messages | | |
| G11 | Trip map (from Booking) | Booking | | |
| G12 | Home, Messages, Activity, Settings (both roles), Driver home, Requests (root screens) | Arrow: none. HW Back: leaves the app | | |
| G13 | Each tab in the bottom bar | Opens that tab and clears history | | |

## H. Logout

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| H1 | Settings → Log out | Confirmation dialog | | | |
| H2 | HW Back while the dialog is open | Dialog closes, still on Settings | | | |
| H3 | Cancel | Dialog closes | | | |
| H4 | Log out → confirm | Login screen; **language is kept** | | | |
| H5 | Log in again as before | Role is passenger; chat has only the 2 seeded messages; search, pickup, drop-off, vehicle, the profile name draft and departure fields are empty; booked-ride and wallet screens show defaults | | | |
| H6 | Log out while in driver mode, log in | Passenger home, not driver | | | |
| H7 | Turn on VoiceOver (iPhone) or TalkBack (Android). Settings → Log out, then swipe through the items | Only the dialog's items can be reached (title, text, Log out, Cancel), **not the Settings rows or the tab bar behind it**. After Cancel everything is reachable again (added in Phase 3-7) | | | |

## I. RTL layout (Arabic) – decides the double-flip question

In Arabic, check each screen and note whether things are mirrored **once** (correct), unmirrored, or mirrored back. Screenshots help.

| # | What to check | Correct RTL looks like | Result | Notes |
|---|---|---|---|---|
| I1 | Header (outside scroll): back arrow position | Arrow on the right, bell on the left | | |
| I2 | Bottom tab bar order | First tab (Home) on the right | | |
| I3 | Home's Find a ride row | The search circle on the right, the arrow on the left | | |
| I4 | Ride card: avatar and chip positions | Avatar on the right, chip on the left | | |
| I5 | Settings row: icon / text / chevron | Icon on the right, chevron (pointing left) on the left | | |
| I6 | Auth header: title and back arrow alignment | Title right-aligned, back arrow on the right | | |
| I7 | Form fields: text alignment and placeholder | Right-aligned | | |
| I8 | Rows with `row-reverse` inside scroll content (info rows, button rows) | Label on the right, value on the left | | |
| I9 | Arabic text in rows without the `rtl` prop (e.g. Home booking rating line "المقاعد…", driver ride "3 مقاعد…") | Right-aligned (known gap if left-aligned) | | |
| I10 | Chat bubbles | Mine on the left, others on the right in Arabic | | |

**If I3–I8 show scroll-content rows going the wrong direction while the header and tabs look right, the double flip is confirmed.**

## J. Startup and stability

| # | Steps | Expected | Result | Notes |
|---|---|---|---|---|
| J1 | Cold start | No red screen or crash; icons appear (note if they pop in late) | | |
| J2 | Rotate / background and return | State preserved, no crash | | |
| J3 | Keyboard: focus fields in the lower half of each form | Field remains visible (note Android vs iOS) | | |

## Summary of baseline results

- Total checks: ____  Passed: ____  Failed: ____  Quirks recorded: ____
- Failures to triage (ID and short note): 
- RTL double flip confirmed? Yes / No / Partly (describe): 

## UI parity (automated only, section L)

`__tests__/smoke/L_ui_parity.test.tsx` renders 25 screens in English and Arabic and compares a hash of each rendered element tree (styles flattened, accessibility props included) with `__tests__/smoke/L_ui_parity.golden.json`. It runs with the rest of `npm run test:smoke` (or alone with `npm run test:parity`). It proves the same elements, styles and accessibility props are rendered; it does not replace the manual checks above, because it cannot see real layout, fonts or icon drawing.

**The golden file never changes silently.** A normal run only compares, and a changed, missing or stale entry fails the test. To change it on purpose:

1. Run `npm run test:parity:update`. It prints exactly which screens and languages changed, were added or removed.
2. Send that list to Amr. Do not commit the golden file until Amr approves it.
3. To see *what* changed on a screen, set `PARITY_DUMP_DIR` (PowerShell: `$env:PARITY_DUMP_DIR="C:\tmp\after"`) and run `npx jest __tests__/smoke/L_ui_parity` once on the last good commit and once on the change; each screen is written as JSON, and the two folders can be diffed.

## Draft persistence (automated only, section M)

`__tests__/smoke/M_draft_persistence.test.tsx` pins how typed values are kept: they survive leaving a screen and coming back (the name being edited, the ride form, the vehicle make and year, the top-up amount, the support text, the chat draft, pick-up and drop-off, the Sign up name and password), the OTP code and the reset passwords are cleared by design, and logout resets all of them (M11). It runs with the rest of `npm run test:smoke`. Nothing in it needs a device.

## U. Live connection and notifications (integration Phase 2; automated in Jest, and checked on a device)

Needs the backend on the test database (README, Backend). Notifications are caused through the API as the seed admins.

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| U1 | Log in; watch the backend log | The app opens one Socket.io connection with the token; logging out closes it | | | |
| U2 | Submit a top-up as a user (`POST /wallet/topups`) and reject it as `finance` (`POST /admin/finance/topups/{id}/reject` with `AMOUNT_MISMATCH` and a note) while the app is open on Home | The bell gets an orange dot within a second, without any refresh | | | |
| U3 | Open Notifications | The rejection is listed in the language in use with its reason as text (not a code), marked "New"; the list says it shows what arrived since the app opened | | | |
| U4 | Tap the card, then go back to Home | Opens the Wallet; after leaving the list the dot is gone | | | |
| U5 | With no notification yet, open Notifications | "No notifications yet" | | | |
| U6 | Revoke the session (`POST /auth/logout-all` with the user's token) | The app returns to Login with "Your session ended" | | | |
| U7 | Open the app in the morning, afternoon and evening (Jordan time) | "Good morning," / "Good afternoon," / "Good evening," (Arabic: صباح الخير، before noon, مساء الخير، after) | | | |
| U8 | Send a `MAINTENANCE` broadcast as the super admin | A banner on Home and Driver home until "Dismiss"; the notification stays in the list | | | |

## V. Account (integration Phase 3; automated in Jest, and checked on a device)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| V1 | Settings as an approved driver: Switch role, and back | The backend keeps the mode (it is the same after a restart); a user without an approved driver profile has no role row | | | |
| V2 | Personal information: Add a photo from the library (the crop screen appears), then Remove | The picture shows in Settings and here (private image, loaded with the token); Remove brings back the initials; a GIF or a file over 5 MB is refused on the phone | | | |
| V3 | Personal information: change the name and Save | "Profile updated"; Save stays off until the name differs and has 2 to 100 characters | | | |
| V4 | Change phone number: a new number and the password, then the code sent to the NEW number | The number changes; the session continues; other devices are logged out | | | |
| V5 | Delete account: password, then the code | The account is removed and Login opens; blocked with a message while there are live bookings or rides, a negative balance or money in the wallet (with a link to the Wallet) | | | |
| V6 | Password & security: Change password with a wrong current password | "The password is wrong"; nothing changes | | | |

## W. Wallet (integration Phase 4; automated in Jest, and checked on a device)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| W1 | Open the Wallet | Available, balance, on hold and "you can withdraw" are the server's numbers (a dash while loading or when the server cannot be reached); Home and Driver home show the same available balance | | | |
| W2 | Fill the top-up form (amount, CliQ reference, date and time from the system dialogs, a screenshot from the gallery) and send | "Waiting for review"; the form empties; the row is in the activity list with its reference | | | |
| W3 | Have Finance approve it (`POST /admin/finance/topups/{id}/approve`) while the Wallet is open | The balance and the row update by themselves; the bell gets a dot | | | |
| W4 | Send with a missing or wrong amount (0.99, 500.01, abc), reference with a space, a time in the future, no screenshot | A message for the first problem; nothing is sent; future days are not selectable in the date dialog | | | |
| W5 | Request a withdrawal that would leave under 1.00 JOD, then the whole available balance | The first is explained (the 1.00 JOD rule, and that emptying the wallet is allowed); the second is held and appears as a waiting withdrawal | | | |
| W6 | Look at the ledger | Titles by type, signed amounts, "Waiting for review" and "Rejected" with the reason as text; Load more when there are more than 20 rows | | | |

## X. Driver application (integration Phase 5; automated in Jest, and checked on a device)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| X1 | Settings with a user who never applied, a pending, a rejected, an approved and a suspended driver | The row says Apply to drive, Driver application, Apply to drive (rejected), Driver profile, Driver profile (suspended), each with its own detail text | | | |
| X2 | Send the application with a field missing or wrong, in order: plate, model, colour, seats (2 to 9), driving licence, its date (after today), vehicle licence, its date, insurance, terms | A message for the first problem; nothing is sent | | | |
| X3 | Fill everything (a PDF and photos from the system file picker, dates from the system dialog) and send | "Application sent"; the screen says it is being reviewed and lists the documents; the typed values are gone | | | |
| X4 | Pick a GIF, then a file over 5 MB | A message for each; the file is not added | | | |
| X5 | Have Verification approve it (`POST /admin/verification/items/{id}/approve`) while the screen is open | The screen changes by itself to the approved driver view with the vehicle, the re-verification date and the wallet minimum | | | |
| X6 | Reject it | The reasons are shown as text; "Apply again" opens an empty form | | | |
| X7 | Approved driver: Send renewed documents, one licence only | Sent; while it waits, no new renewal or vehicle change can be sent | | | |
| X8 | Approved driver: Change vehicle | Sent; the notice says no new rides can be offered until it is decided; the same notice is at the top of Driver home | | | |
| X9 | Suspended driver | Driver home shows the suspension notice and a button to send renewed documents; Change vehicle is not offered | | | |

## Y. Places, the map and offering rides (integration Phase 6; automated in Jest, and checked on a device)

(E4, E5, E6 and E11 were replaced by this section; K10 by Y6.)

| #  | Steps | Expected | EN | AR | Notes |
|----|-------|----------|----|----|-------|
| Y1 | Driver home, then Open on a ride | The real upcoming rides (status, departure, route, seats free); My ride shows the map with the route and the pins | | | |
| Y2 | Create new ride: the start on the map | The map opens at the phone (or central Amman without permission, without waiting); Confirm start stays disabled until the center has an address; dragging lifts the pin and shows "…"; a tap moves the camera; the search moves it and names the place; outside Jordan, no address or the service down: a message and Confirm disabled | | | |
| Y3 | Confirm start, then Back (arrow and phone key) | The destination step with the start pin; Back returns to the start, still chosen and ready to confirm; Back again returns to Driver home | | | |
| Y4 | Confirm a destination | The route review: the road route on the full map, distance, minutes, the estimated fare; a failed route shows the pins and the reason, no line, and Continue disabled | | | |
| Y5 | Add stops (up to 5) on the map, change one, remove one | The stops stay in order; a new stop opens halfway between start and destination; the route passes through them | | | |
| Y6 | Continue, then publish with something missing or wrong, in order | Departure, departure window (30 minutes, 8 days), seats (0, 4, text): a notice each, nothing sent | | | |
| Y7 | Publish a complete ride | "Your ride is published", listed on Driver home, the form empty next time | | | |
| Y8 | Provoke the server's refusals (overlap, 4 active rides, low balance, detour) | Each in words; a low balance has a button to the wallet; the draft stays | | | |
| Y9 | A wallet under the driver minimum, or a vehicle change waiting | A notice before the form; publishing does nothing | | | |
| Y10 | My ride: Edit | Before any acceptance the map steps open on the ride's own places, then the details; after one the map steps are skipped and only the seats change, upwards; "Nothing was changed" when nothing changed | | | |
| Y11 | My ride: Cancel ride | The cost first (free, or late with the compensation), a reason is required, then Driver home with a notice | | | |
| Y12 | Change a ride from another device or the admin API | The open ride and the list reload by themselves | | | |
| Y13 | Driver home: Open a ride | My ride shows the route on the map (the driver has no Map tab) | | | |
| Y14 | Departure field | The date dialog opens on the first allowed day, earlier days greyed | | | |

## Z. The booking handshake (integration Phase 7; automated in Jest, and checked on a device)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| Z1 | Rides: two places and a day and time (the driver's departure sheet, from now to 7 days ahead), Search | The rides of that day, the nearest to the chosen time first; with none, the later ones on the route, or "No rides found" | | | |
| Z2 | Ride details, then "Request to join" | The request is sent with the two places and the way to pay; each refusal is explained; a low balance links to the wallet | | | |
| Z3 | The Booking screen | Pending with the time left; accepted with the plate and "Message driver"; rejected, expired or cancelled with the reason | | | |
| Z4 | The driver answers (API) while the Booking is open | It changes by itself; also after the connection comes back and on returning to the app | | | |
| Z5 | Booking: Wallet / Cash; Cancel booking | The method changes until paid; Cancel shows its cost first (free, or the deposit goes to the driver), then confirms | | | |
| Z6 | Home | The bookings follow `booking:updated` and the notifications | | | |
| Z7 | Tap a booking notification | It opens that booking; a request notification opens Passenger requests | | | |
| Z8 | Driver: Passenger requests | Name, photo, rating, pick-up and drop-off, time left; Accept; Reject asks a reason; a full ride or an expired request is explained and the list refreshes | | | |
| Z9 | Driver: My ride → Passengers | Accepted passengers; Remove shows free (within 10 minutes) or the compensation, asks a reason; Message opens the chat | | | |

## TR. The trip (integration Phase 9; automated in Jest, the device rows in the final pass)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| TR1 | My ride of a ride later than 15 minutes, or with no accepted passenger | Start is disabled and says from when, or that a passenger must be accepted | | | |
| TR2 | Start in the window, with the location not allowed "all the time" | An explanation and "Open phone settings"; the ride does not start | | | |
| TR3 | Start with the permission (`node live/tools/shift-ride.cjs <id>` brings a test ride into the window) | The ride starts and the active ride opens; the distance driven grows with the fixes | | | |
| TR4 | Active ride: Arrived far away, then near | The metres to the pick-up; then On board and No-show (enabled after 10 minutes) | | | |
| TR5 | Dropped off, then End ride | The fare (paid or not); End asks first and names who never boarded; the GPS stops | | | |
| TR6 | Passenger: the trip map during the ride (Home, "Open the trip") | "Waiting for the driver", then the live position; after 15 s without a fix, "Last updated hh:mm:ss" | | | |
| TR7 | Lose the connection and get it back | The passenger's map follows again (the ride room is joined again) | | | |
| TR5b | End ride with a passenger paid from the wallet | "Rate your trip with …" right there on the ended ride | | | |
| TR8 | Tap RIDE_STARTED or DEPARTURE_SOON | Passenger: the trip map. Driver: My ride (Start ride / Open the active ride) | | | |

## PY. After the trip (integration Phase 10)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| PY1 | Booking: a wallet fare the wallet could not pay | "Payment due", Pay now; still too low: a link to the wallet | | | |
| PY2 | Booking: a cash fare | "I paid in cash" confirms it; the driver is asked to confirm | | | |
| PY3 | A paid trip | Rate it: stars required, review up to 500 characters, sent once; then "You rated this trip" | | | |
| PY4 | Driver: My ride after the end, a cash fare | Confirm cash received, or Report not paid (explained if the passenger has not confirmed yet) | | | |
| PY5 | The Activity tab with paid trips not rated (both roles) | "Waiting for your rating"; rating one removes it; Home has no rating card | | | |
| PY6 | The Activity tab (passenger, driver) | The ended trips with outcome, fare, payment, ratings; "Show more"; "No ride history available" when empty | | | |
| PY7 | Tap a payment notification | The booking (passenger) or My ride (driver) | | | |

## SF. Safety and support (integration Phase 11; automated in Jest, the device rows in the final pass)

| # | Steps | Expected | EN | AR | Notes |
|---|---|---|---|---|---|
| SF1 | Share trip | The share sheet with the driver, vehicle, plate, route and arrival | | | |
| SF2 | Help and support: a cash dispute | A booking must be chosen; "Request #id received" | | | |
| SF3 | A request with an image | Sent; listed under My requests | | | |
| SF4 | Open a request; Support resolves it | The status and the resolution, updated without leaving the screen | | | |
| SF5 | A no-show booking | "Dispute the no-show" opens the form filled in | | | |
