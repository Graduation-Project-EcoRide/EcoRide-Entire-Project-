# Driver UI rework (owner request, 2026-12-15)

The owner asked for a cleaner driver experience and left the design decisions to Claude. This file is the plan and its rules.

## What the owner asked

1. Driver Home: remove the greeting header ("Good afternoon / Your rides") and the "Rate your trips" card.
2. Rating is not a page of its own: it is offered when a trip ends, and from the new Activity tab.
3. Driver Home order: Available balance, then a "Create ride" button that is not a plain rectangle, then My rides (unchanged).
4. Driver tab bar: Home, Messages, **Activity** (replaces Map), Settings. Ride history moves out of Settings into Activity.

## Decisions (Claude, as asked)

- **Driver only** at the time. Since 2026-12-17 the passenger follows the same pattern, adapted to the passenger: [PASSENGER_UI_PLAN.md](PASSENGER_UI_PLAN.md). That rework also made Messages a real tab for the driver (no back arrow) and gave the map picker the role's colour (still teal for the driver).
- **Create ride button:** a pill-shaped "extended FAB" style button (Material 3): a large stadium shape in the driver's teal, a white circle with a "+" on the leading side, a title and a one-line hint, and a soft shadow. Inline under the balance, not floating over the tab bar (Material advises against a FAB above a bottom bar).
- **Activity tab** (name from the common ride-app pattern, e.g. Uber's "Activity"): a header, "Waiting for your rating" (the trips not rated yet, rated inline), then the rides you drove (the old driver history). A past ride opens My ride, which already shows each passenger's rating.
- **The active ride gets its own screen.** The Map tab was where an in-progress ride lived (GPS, passenger steps, End ride). It moves to a stack screen `activeRide`, opened from Start ride, from My ride ("Open the active ride"), and from the Open button of the ride-in-progress card in My rides on Driver home (there is no banner). The driver's "next ride" map preview is dropped: My ride already shows the ride's map.
- **Rating after the trip:** when a ride has ended, the active-ride screen offers a rating for every passenger whose fare is paid (the backend allows a rating only after payment). Cash fares are rated later from Activity or My ride.
- **Trip notifications** (departure soon, end-ride prompt, ...) open My ride for the driver instead of the Map tab.

## Round 2 (owner request, same day)

- **Date and time:** the Android clock dialog is replaced by EcoRide's own bottom sheet (`src/components/DateTimeField.tsx`) for every date-and-time field (ride departure, CliQ transfer time): the choice in large type at the top, day chips (Today, Tomorrow, ...; "Other date" opens the system calendar), a 12-hour grid, the minute (quarter chips and ±1 steps), a large AM / PM switch with the chosen half filled, then Cancel / Confirm. The field shows the time in 12 hours with AM or PM. A time outside the allowed window is flagged in the sheet; the screen's own checks still decide. Date-only fields keep the system calendar; iOS keeps its compact picker.
- **Driver home:** the "Open accepted-ride messages" button is removed (Messages is a tab).
- **Driver Messages:** two sections in a pill switch: **Passengers** (the conversations with accepted passengers, the default) and **Requests** (the pending requests with Accept / Reject, and a badge with how many are waiting). Passenger requests (from "Manage requests" and the notifications) is the same list.

## Round 3 (owner request)

- **Requests look like passengers:** in the driver's Messages (and in Passenger requests) a pending request is the same rectangular card as an accepted passenger: the person, the points, the departure, and the time left as a chip. The card has no buttons; tapping it opens the request page.
- **The request page is the chat with the passenger** (round 4): the name at the top with the time left, the points and the fare, **Accept** and **Reject** (Reject asks for a reason) under them, then the messages and the message box, exactly like a passenger's chat. This needed a backend change, decided by the owner: **F54**, the chat is open while the booking is `pending` or `accepted` (it was `accepted` only), so the driver and the passenger can talk before the answer. Accepting keeps the chat and removes the two buttons; rejecting goes back to the list. The passenger's Messages also lists a pending request's chat.

## Rules for this work

- No backend changes, no new packages, no new endpoints.
- Every new text has English and Arabic; layouts flip in RTL; colours only from `theme.ts`.
- `npm run typecheck`, `npm run lint` and `npm run test:smoke` must pass. Tests that pinned the old driver UI are updated to the new one.
- The UI parity golden changes on purpose: the changed screens are listed in the report, and the owner approves before any commit.
- No commits without the owner's yes.
