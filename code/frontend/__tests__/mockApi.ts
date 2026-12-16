/**
 * A `fetch` replacement for the smoke tests: a table of canned answers per route, no business logic
 * (docs/INTEGRATION_ROADMAP.md, Part D). The app's real API client runs against it.
 *
 *   mockApi.on("POST /auth/login", 401, apiError("INVALID_CREDENTIALS", { attemptsLeft: 4 }));
 *   mockApi.on("POST /auth/register/verify", (req) => ({ status: 201, body: { data: session() } }));
 *   expect(mockApi.calls("POST /auth/login")[0]?.body).toEqual({ phone: "+962790000000", password: "abc123" });
 *
 * Routes are "METHOD /path" without the /api/v1 prefix; `{id}`-style parts match any segment. A call with no
 * route answers 500 and is recorded in `unexpected`, which the shared setup turns into a test failure.
 */
import * as fixtures from "./apiFixtures";

export type MockRequest = {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
  headers: Record<string, string>;
};
type Answer = { status: number; body?: unknown };
type Handler = (request: MockRequest) => Answer;

const routes = new Map<string, Handler>();
const log: { route: string; request: MockRequest }[] = [];
const unexpected: string[] = [];

function defaults() {
  // What the answers remember, like the backend: the name and photo the user changed, the mode, the phone.
  let registeredName = "Maya Al-Salem";
  const changed: Partial<Parameters<typeof fixtures.user>[0]> = {};
  const me = () => fixtures.user(changed);
  const myRides: ReturnType<typeof fixtures.driverRide>[] = [];
  // the passenger's bookings: what POST /bookings creates is listed, read, changed and cancelled like on the server
  // it starts with two active bookings, a pending one and an accepted one with the chat open
  const myBookings: ReturnType<typeof fixtures.booking>[] = [fixtures.booking(), fixtures.acceptedBooking()];
  // the chats: what a test sends is kept, like the server does; the accepted booking starts with two messages
  const chats: Record<number, ReturnType<typeof fixtures.chatMessage>[]> = {
    32: [fixtures.chatMessage({ id: 1, senderId: 22, mine: false, body: "I’ll be at the north entrance." }), fixtures.chatMessage({ id: 2, senderId: 1, mine: true, body: "Thanks, I’ll look for you there." })],
  };
  const pastBookings = [fixtures.booking({ id: 21, status: "completed", fare: "0.34", paymentStatus: "paid", expiresAt: null, rating: { given: 5, received: 4 } })];
  const tickets: { id: number; category: string; priority: string; status: string; createdAt: string; resolution: string | null }[] = [];
  const bookingOf = (req: MockRequest) => myBookings.find((candidate) => String(candidate.id) === req.path.split("/")[2]);
  // the ledger remembers what a test submits, like the backend
  const ledger = [
    fixtures.transaction({ id: 2, type: "fare", amount: "-8.50", cliqReference: null, createdAt: "2026-12-11T15:00:00.000Z" }),
    fixtures.transaction({ id: 1 }),
  ];
  return {
    "POST /auth/login": () => ({ status: 200, body: { data: fixtures.session() } }),
    "GET /me": () => ({ status: 200, body: { data: me() } }),
    "PATCH /me": (req: MockRequest) => {
      changed.fullName = String((req.body as { fullName?: string }).fullName ?? "");
      return { status: 200, body: { data: me() } };
    },
    "PUT /me/photo": () => {
      changed.photoUrl = "/api/v1/users/1/photo";
      return { status: 200, body: { data: { photoUrl: changed.photoUrl } } };
    },
    "DELETE /me/photo": () => {
      changed.photoUrl = null;
      return { status: 204 };
    },
    "PATCH /me/mode": (req: MockRequest) => {
      changed.lastMode = (req.body as { mode: "passenger" | "driver" }).mode;
      return { status: 200, body: { data: me() } };
    },
    "POST /me/password": () => ({ status: 200, body: { data: { token: "new-token", expiresAt: "2027-01-11T08:00:00.000Z" } } }),
    "POST /me/phone/otp": () => ({ status: 202, body: { data: { resendAfterSec: 60 } } }),
    "POST /me/phone": (req: MockRequest) => ({
      status: 200,
      body: { data: { ...fixtures.session({ phone: String((req.body as { newPhone?: string }).newPhone ?? "") }), token: "phone-token" } },
    }),
    "POST /me/deletion/otp": () => ({ status: 202, body: { data: { resendAfterSec: 60 } } }),
    "DELETE /me": () => ({ status: 204 }),
    "POST /auth/logout-all": () => ({ status: 204 }),
    // the driver: the profile of the user's driver status (404 for a passenger who never applied), the public settings
    "GET /driver/profile": () => {
      const driver = me().driver;
      return driver ? { status: 200, body: { data: fixtures.driverProfile({ status: driver.status }) } } : { status: 404, body: fixtures.apiError("NOT_A_DRIVER") };
    },
    "GET /settings/public": () => ({ status: 200, body: { data: fixtures.publicSettings() } }),
    "POST /driver/application": () => ({ status: 201, body: { data: fixtures.driverProfile({ status: "pending", pendingItem: "application", documents: [] }) } }),
    "POST /driver/renewal": () => ({ status: 201, body: { data: fixtures.driverProfile({ pendingItem: "renewal" }) } }),
    "POST /driver/vehicle-change": () => ({ status: 201, body: { data: fixtures.driverProfile({ pendingItem: "vehicle_change" }) } }),
    // addresses and routes: a small fixed catalogue; the route is the straight line through the points, 8.44 km and 12 minutes a leg
    "GET /geo/search": (req: MockRequest) => {
      const language = req.query.lang === "ar" ? "ar" : "en";
      const q = String(req.query.q ?? "").toLowerCase();
      const found = fixtures.PLACES.filter((place) => place.en.toLowerCase().includes(q) || place.ar.includes(q));
      return { status: 200, body: { data: found.map((place) => ({ address: place[language], lng: place.lng, lat: place.lat })) } };
    },
    "GET /geo/reverse": (req: MockRequest) => ({ status: 200, body: { data: { address: req.query.lang === "ar" ? "شارع الرفيق، عمّان" : "Al-Hariri Avenue, Amman" } } }),
    "POST /geo/route": (req: MockRequest) => {
      const points = (req.body as { points: { lng: number; lat: number }[] }).points;
      const legs = points.length - 1;
      return { status: 200, body: { data: { coordinates: points.map((point) => [point.lng, point.lat]), distanceKm: 8.44 * legs, durationMin: 12 * legs } } };
    },
    // the driver's rides: what POST /rides creates is listed, edited and cancelled like on the server
    "GET /rides/mine": (req: MockRequest) => {
      const past = req.query.status === "past";
      const data = past ? [{ ...fixtures.rideSummary(fixtures.driverRide({ id: 5, status: "completed", departureAt: "2026-12-01T07:30:00.000Z" })), completedBookings: 2, fareTotal: "0.68", actualKm: 8.4 }] : myRides.filter((ride) => ride.status === "available" || ride.status === "full").map(fixtures.rideSummary);
      return { status: 200, body: { data, meta: { page: 1, pageSize: 20, hasMore: false } } };
    },
    "POST /rides": (req: MockRequest) => {
      const body = req.body as { start: fixtures.PlaceT; end: fixtures.PlaceT; stops?: fixtures.PlaceT[]; departureAt: string; seats: number };
      const ride = fixtures.driverRide({
        id: 100 + myRides.length,
        start: body.start,
        end: body.end,
        stops: (body.stops ?? []).map((stop, index) => ({ seq: index + 1, ...stop })),
        departureAt: body.departureAt,
        seatsTotal: body.seats,
        seatsAvailable: body.seats,
      });
      myRides.push(ride);
      return { status: 201, body: { data: ride } };
    },
    // a ride of the driver, or else any ride as a passenger reads it
    "GET /rides/{id}": (req: MockRequest) => {
      const ride = myRides.find((candidate) => String(candidate.id) === req.path.split("/")[2]);
      return { status: 200, body: { data: ride ?? fixtures.publicRide({ id: Number(req.path.split("/")[2]) }) } };
    },
    "GET /rides/search": () => ({ status: 200, body: { data: { rides: [fixtures.searchItem()], alternativeTimes: [] } } }),
    "GET /users/{id}/profile": () => ({ status: 200, body: { data: fixtures.publicProfile() } }),
    // active: the ones still going on; past: the history (one paid trip, rated both ways, unless a test adds more)
    "GET /bookings/mine": (req: MockRequest) => {
      const past = req.query.status === "past";
      const data = past ? pastBookings : myBookings.filter((item) => ["pending", "accepted", "on_board"].includes(item.status) || (item.status === "completed" && item.paymentStatus !== "paid"));
      return { status: 200, body: { data, meta: { page: 1, pageSize: 20, hasMore: false } } };
    },
    "POST /bookings/{id}/pay": (req: MockRequest) => {
      const found = bookingOf(req);
      if (found) found.paymentStatus = "paid";
      return { status: 200, body: { data: { booking: found, fare: found?.fare ?? "0.34" } } };
    },
    "POST /bookings/{id}/cash/confirm": () => ({ status: 200, body: { data: { booking: fixtures.booking({ status: "completed" }), paid: false } } }),
    "POST /bookings/{id}/cash/report-unpaid": () => ({ status: 200, body: { data: { booking: fixtures.booking({ status: "completed", paymentStatus: "disputed" }) } } }),
    "POST /bookings/{id}/rating": () => ({ status: 201, body: { data: { bookingId: 31, rating: 5 } } }),
    "GET /ratings/pending": () => ({ status: 200, body: { data: [], meta: { page: 1, pageSize: 20, hasMore: false } } }),
    "POST /bookings": (req: MockRequest) => {
      const body = req.body as { rideId: number; pickup: fixtures.PlaceT; dropoff: fixtures.PlaceT; paymentMethod: "wallet" | "cash" };
      const created = fixtures.booking({ id: 300 + myBookings.length, rideId: body.rideId, pickup: body.pickup, dropoff: body.dropoff, paymentMethod: body.paymentMethod });
      myBookings.push(created);
      return { status: 201, body: { data: created } };
    },
    "GET /bookings/{id}": (req: MockRequest) => {
      const found = bookingOf(req);
      return found ? { status: 200, body: { data: found } } : { status: 404, body: fixtures.apiError("NOT_FOUND") };
    },
    "GET /bookings/{id}/cancellation-preview": () => ({ status: 200, body: { data: { cancellable: true, free: true, rule: "pending", depositAtRisk: "1.00" } } }),
    "POST /bookings/{id}/cancel": (req: MockRequest) => {
      const found = bookingOf(req);
      if (found) found.status = "cancelled";
      return { status: 200, body: { data: { booking: found, depositRefunded: true } } };
    },
    "PATCH /bookings/{id}/payment-method": (req: MockRequest) => {
      const found = bookingOf(req);
      if (found) found.paymentMethod = (req.body as { paymentMethod: "wallet" | "cash" }).paymentMethod;
      return { status: 200, body: { data: found } };
    },
    "GET /bookings/{id}/messages": (req: MockRequest) => {
      const id = Number(req.path.split("/")[2]);
      const after = Number(req.query.after ?? 0);
      const found = myBookings.find((item) => item.id === id);
      const log = (chats[id] ?? []).filter((item) => item.id > after);
      // the chat is open while the booking is pending or accepted (backend F54)
      return { status: 200, body: { data: log, meta: { chatOpen: found?.status === "pending" || found?.status === "accepted" } } };
    },
    "POST /bookings/{id}/messages": (req: MockRequest) => {
      const id = Number(req.path.split("/")[2]);
      const found = myBookings.find((item) => item.id === id);
      if (found?.status !== "pending" && found?.status !== "accepted") return { status: 409, body: fixtures.apiError("CHAT_CLOSED") };
      const log = (chats[id] ??= []);
      const sent = fixtures.chatMessage({ id: 100 + log.length, senderId: 1, mine: true, body: String((req.body as { body: string }).body) });
      log.push(sent);
      return { status: 201, body: { data: sent } };
    },
    "POST /bookings/{id}/accept": () => ({ status: 200, body: { data: { booking: fixtures.acceptedBooking(), rideFull: false, autoRejectedIds: [], cancelledOverlapIds: [] } } }),
    "POST /bookings/{id}/reject": () => ({ status: 200, body: { data: { booking: fixtures.booking({ status: "rejected" }) } } }),
    "POST /bookings/{id}/remove": () => ({ status: 200, body: { data: { booking: fixtures.booking({ status: "cancelled" }), late: false, compensation: "0.00" } } }),
    // the trip: the steps answer like the server; a test overrides what it checks
    "POST /rides/{id}/start": (req: MockRequest) => {
      const ride = myRides.find((candidate) => String(candidate.id) === req.path.split("/")[2]) ?? fixtures.driverRide();
      return { status: 200, body: { data: { ...ride, status: "in_progress", startedAt: "2026-12-12T07:00:00.000Z" } } };
    },
    "GET /rides/{id}/location": () => ({ status: 404, body: fixtures.apiError("NO_LOCATION_YET") }),
    "POST /bookings/{id}/arrived": () => ({ status: 200, body: { data: fixtures.request({ status: "accepted", arrivedAt: "2026-12-12T07:00:00.000Z" }) } }),
    "POST /bookings/{id}/on-board": () => ({ status: 200, body: { data: fixtures.request({ status: "on_board" }) } }),
    "POST /bookings/{id}/no-show": () => ({ status: 200, body: { data: fixtures.request({ status: "no_show" }) } }),
    "POST /bookings/{id}/drop-off": () => ({ status: 200, body: { data: { booking: fixtures.request({ status: "completed", fare: "0.34" }), fare: "0.34", paid: true, fallback: false } } }),
    "POST /rides/{id}/end": () => ({ status: 200, body: { data: { ride: fixtures.driverRide({ status: "completed" }), actualKm: 8.4, fares: [{ bookingId: 61, fare: "0.34", paid: true, fallback: false }], commission: "0.10", cancelledNotBoardedIds: [] } } }),
    // support: what a test sends becomes a ticket of the user's list, like on the server
    "POST /support/tickets": (req: MockRequest) => {
      const body = (req.body as { _parts?: [string, unknown][] })?._parts ? Object.fromEntries((req.body as { _parts: [string, unknown][] })._parts) : (req.body as Record<string, unknown>);
      const ticket = { id: 900 + tickets.length, category: String(body.category), priority: "normal", status: "open", createdAt: "2026-12-12T07:00:00.000Z", resolution: null };
      tickets.unshift(ticket);
      return { status: 201, body: { data: ticket } };
    },
    "GET /support/tickets/mine": () => ({ status: 200, body: { data: tickets, meta: { page: 1, pageSize: 50, hasMore: false } } }),
    "GET /support/tickets/{id}": (req: MockRequest) => {
      const found = tickets.find((ticket) => String(ticket.id) === req.path.split("/")[3]);
      return found ? { status: 200, body: { data: { ...found, description: "The fare was charged twice", bookingId: 31, rideId: null, mergedIntoId: null, resolvedBy: null } } } : { status: 404, body: fixtures.apiError("NOT_FOUND") };
    },
    "POST /support/sos": () => ({ status: 201, body: { data: { ticketId: 950 } } }),
    "GET /rides/{id}/requests": () => ({ status: 200, body: { data: [] } }),
    "GET /rides/{id}/bookings": () => ({ status: 200, body: { data: [] } }),
    "PATCH /rides/{id}": (req: MockRequest) => {
      const ride = myRides.find((candidate) => String(candidate.id) === req.path.split("/")[2]);
      if (!ride) return { status: 404, body: fixtures.apiError("NOT_FOUND") };
      const body = req.body as { seats?: number; departureAt?: string };
      if (body.seats !== undefined) {
        ride.seatsAvailable += body.seats - ride.seatsTotal;
        ride.seatsTotal = body.seats;
      }
      if (body.departureAt) ride.departureAt = body.departureAt;
      return { status: 200, body: { data: ride } };
    },
    "GET /rides/{id}/cancellation-preview": () => ({ status: 200, body: { data: { late: false, affectedPassengers: 0, compensationPerPassenger: "1.00", compensationTotal: "0.00" } } }),
    "POST /rides/{id}/cancel": (req: MockRequest) => {
      const ride = myRides.find((candidate) => String(candidate.id) === req.path.split("/")[2]);
      if (!ride) return { status: 404, body: fixtures.apiError("NOT_FOUND") };
      ride.status = "cancelled";
      return { status: 200, body: { data: { ride, late: false, compensatedBookingIds: [], cancelledPendingIds: [] } } };
    },
    "GET /wallet": () => ({ status: 200, body: { data: fixtures.wallet() } }),
    "GET /wallet/transactions": () => ({ status: 200, body: { data: ledger, meta: { page: 1, pageSize: 20, hasMore: false } } }),
    "POST /wallet/topups": (req: MockRequest) => {
      const parts = Object.fromEntries((req.body as { _parts: [string, unknown][] })._parts);
      const row = fixtures.transaction({
        id: ledger.length + 100,
        amount: String(parts.amount),
        status: "pending",
        cliqReference: String(parts.cliqReference),
        createdAt: "2026-12-12T07:00:00.000Z",
      });
      ledger.unshift(row);
      return { status: 201, body: { data: row } };
    },
    "POST /wallet/withdrawals": (req: MockRequest) => {
      const body = req.body as { amount: string };
      const row = fixtures.transaction({ id: ledger.length + 100, type: "withdrawal", amount: "-" + body.amount, status: "pending", cliqReference: null, createdAt: "2026-12-12T07:00:00.000Z" });
      ledger.unshift(row);
      return { status: 201, body: { data: { ...row, warning: null } } };
    },
    "POST /auth/register": (req: MockRequest) => {
      registeredName = String((req.body as { fullName?: string }).fullName ?? registeredName);
      return { status: 202, body: { data: { phone: "+962791112222", otpSent: true, resendAfterSec: 60 } } };
    },
    "POST /auth/register/verify": () => ({ status: 201, body: { data: fixtures.session({ fullName: registeredName, phone: "+962791112222" }) } }),
    "POST /auth/otp/resend": () => ({ status: 202, body: { data: { resendAfterSec: 60 } } }),
    "POST /auth/login/unlock": () => ({ status: 204 }),
    "POST /auth/password/forgot": () => ({ status: 202, body: { data: { resendAfterSec: 60 } } }),
    "POST /auth/password/reset": () => ({ status: 204 }),
    "POST /auth/logout": () => ({ status: 204 }),
  } satisfies Record<string, Handler>;
}

function matches(pattern: string, route: string): boolean {
  const re = new RegExp("^" + pattern.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\\?\{\w+\\?\}/g, "[^/]+") + "$");
  return re.test(route);
}

async function fakeFetch(input: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}) {
  const url = new URL(input);
  const path = url.pathname.replace(/^\/api\/v1/, "");
  const method = (init.method ?? "GET").toUpperCase();
  const route = `${method} ${path}`;
  const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
  const request: MockRequest = { method, path, query: Object.fromEntries(url.searchParams), body, headers: init.headers ?? {} };
  log.push({ route, request });
  const handler = routes.get(route) ?? [...routes.entries()].find(([pattern]) => matches(pattern, route))?.[1];
  let answer: Answer;
  if (handler) answer = handler(request);
  else {
    unexpected.push(route);
    answer = { status: 500, body: fixtures.apiError("INTERNAL_ERROR") };
  }
  const text = answer.body === undefined ? "" : JSON.stringify(answer.body);
  return { ok: answer.status >= 200 && answer.status < 300, status: answer.status, text: async () => text };
}

export const mockApi = {
  /** Answer `route` with a status and body, or with a function of the request. Replaces any earlier answer. */
  on(route: string, statusOrHandler: number | Handler, body?: unknown) {
    routes.set(route, typeof statusOrHandler === "function" ? statusOrHandler : () => ({ status: statusOrHandler, body }));
  },
  /** Make the network itself fail (no answer at all) for `route`. */
  offline(route: string) {
    routes.set(route, () => {
      throw new TypeError("Network request failed");
    });
  },
  /** The requests made to `route` (a pattern as in `on`), oldest first. */
  calls(route: string): MockRequest[] {
    return log.filter((entry) => matches(route, entry.route) || entry.route === route).map((entry) => entry.request);
  },
  /** Routes called without an answer set up (should stay empty). */
  unexpected(): string[] {
    return [...unexpected];
  },
  /** Back to the default answers, with no calls recorded. Run before every test by the shared setup. */
  reset() {
    routes.clear();
    log.length = 0;
    unexpected.length = 0;
    for (const [route, handler] of Object.entries(defaults())) routes.set(route, handler as Handler);
  },
  fetch: fakeFetch,
};
