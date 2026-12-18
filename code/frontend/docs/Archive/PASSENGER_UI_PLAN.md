# Passenger UI rework (owner request, 2026-12-17)

The owner asked for the driver's redesign ([DRIVER_UI_PLAN.md](DRIVER_UI_PLAN.md)) to be carried over to the passenger, adapted to what a passenger does: they find and request a ride, they do not create one. The map, choosing places on it, and the tab bar were named. The design decisions were left to Claude.

## Decisions (Claude, as asked)

- **The same four tabs as the driver: Home, Messages, Activity, Settings.** The passenger's Rides and Map tabs are gone. Finding a ride is Home's main action (like the driver's Create ride). The trip map is a screen opened from the trip, as the driver's active ride is. Both roles now share the tab bar; only Home and the colour differ.
- **Home, in the driver's layout and the passenger's green:** no greeting and no rating card, then the available balance, then a pill-shaped **Find a ride** button (the driver's extended-FAB style: a white circle with a search icon, a title, the hint "Pick-up, drop-off and day"), then **My bookings**. The cards have no chat button, because Messages is a tab (driver round 2). A pending card says "Waiting for the driver's answer" and an accepted one says "Seat confirmed". **The trip under way** (the ride has started and the booking is accepted or on board) gets the whole-card style of the driver's ride in progress: green tint, green outline, a solid chip, "Your trip is under way" and a filled **Open the trip** button that goes straight to the trip map. Every other card opens the Booking.
- **Finding a ride is three steps on the map,** the passenger's version of the driver's create-ride steps:
  1. **Choose the pick-up** on the full-screen map picker (the driver's `LocationPicker`: a fixed center pin, the address of the center, tap, search and My location).
  2. **Choose the drop-off,** with the pick-up shown as a pin.
  3. **Find a ride:** the two places on a map with the road route between them ("Your trip: 10.5 km · 14 min", from `POST /geo/route`), each place a row that reopens its picker (Confirm then returns here), then the day, **Search rides** and the results.

  A passenger has no stops: a ride passes near their two points, and the search matches those points, not the preview line. Changing a place clears the old results. The places are kept while the user is signed in, so the next search opens on them.
- **The map picker takes the role's colour** (`useAccent`): green for the passenger, teal for the driver, as before. The pin, the button, Cancel, My location and the spinner follow it.
- **The trip map is a stack screen,** `map`, titled "Your trip". It opens from the trip under way on Home, from "Open the trip map" on an accepted or on-board Booking, and from the trip notifications. It shows the booking that was opened, or picks the current one for a notification.
- **Messages has two sections, like the driver's:** **Drivers** (the bookings whose chat is open) and **Requests** (the requests still waiting for the driver's answer; their chat is open since F54), with a count on Requests. Each card opens the conversation. Messages is now a real tab for both roles: no back arrow, and hardware Back leaves the app, like the other tabs.
- **Activity for the passenger:** "Waiting for your rating" (rated in place), then "Your trips" (the ended bookings with outcome, fare, payment and ratings). It replaced the Ride history screen and the Ride history row in Settings, so the `history` screen is gone for both roles.
- **Booking:** "Back to rides" became **Back to Home**, and an accepted or on-board booking has **Open the trip map** next to Share trip.

## The wider search (owner request, same day; backend decision F55)

A search always shows something to choose from, wherever the two points are:

- When a ride passes near both points (the 1 km match radius), it is listed as before ("Matching rides").
- When none does that day, the screen says so and lists, in this order:
  1. the later days' rides on the exact route ("Your exact route, another day");
  2. "Passing near your pick-up";
  3. "Passing near your drop-off";
  4. "Other rides close to your route", the shorter walk first.

  These are the rides of that day, or of the next 7 days when the day has none going the passenger's way.
- Each such card says how far the passenger walks at both ends ("1.2 km from your pick-up · 4.0 km from your drop-off").
- Rides going the other way are never shown: they cannot carry the passenger.
- **The request rule did not change.** A nearby ride is requested at the two points of its route nearest the passenger's (`meetPickup`, `meetDropoff` in the search answer). Ride details names them with the address lookup ("You board at …", "You get off at …"), and Request to join sends them. The driver's route and the 1 km rule stay as they are, so the driver accepts a request exactly as before.
- The only time the list is empty is when no ride at all goes the passenger's way in the next 7 days, and the screen says so.

## What did not change

- The backend (until the wider search above, F55), the request, the payment and the rating flows.
- The driver's screens, except that Messages has no back arrow now (it is a tab).
- The role colours: the passenger stays light green, the driver teal.

## Rules followed

- No backend change, no new package, no new endpoint.
- Every new text has English and Arabic; layouts flip in RTL; colours only from `theme.ts`.
- `npm run typecheck`, `npm run lint`, `npm run test:smoke` and `npm run perf` pass. Tests that pinned the old passenger UI were updated to the new one (sections C, F, G, H, I, K, M, N, O, PY, TR, U, A, D, E, Y, Z, the parity golden and the perf cases).
- The UI parity golden changed on purpose. The screens are listed in the report, and the owner approves before any commit.
