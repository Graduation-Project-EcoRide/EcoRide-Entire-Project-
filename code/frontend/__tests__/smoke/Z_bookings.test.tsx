/**
 * Section Z: the booking handshake (integration Phase 7; FR07-FR10, FR15, FR18, UC-03, UC-04, UC-14, UC-24). The server is the mock
 * route table (the passenger's bookings start as one pending and one accepted, see mockApi.ts); the clock is 12 Dec 2026, 10:00 in Jordan.
 *
 * Z1  search: the query, the day, the empty answers, its refusals
 * Z2  ride details: the public ride, the driver's profile, the deposit, the request and each refusal
 * Z3  the booking: pending with the time left, accepted with the plate, the end states with their reason
 * Z4  it follows the server: booking:updated, a notification, a reconnect, returning to the app
 * Z5  payment method and cancelling (the cost first)
 * Z6  Home: the real states
 * Z7  a notification opens the right screen
 * Z8  Passenger requests (driver): accept, reject with a reason, the refusals that refresh the list
 * Z9  My ride: the passengers and removing one (free within 10 minutes, otherwise compensation)
 */
import { describe, expect, jest } from "@jest/globals";
import { AppState } from "react-native";
import { act, screen } from "@testing-library/react-native";
import { acceptedBooking, apiError, booking, driverRide, place, request, rideSummary, searchItem, chatMessage } from "../apiFixtures";
import {
  arrowBack,
  forLangs,
  hasLabel,
  hasText,
  isAt,
  login,
  mockApi,
  mockSockets,
  openTab,
  pickDateTime,
  press,
  pressLabel,
  pressRole,
  rows,
  searchRides,
  serverEmit,
  settle,
  startApp,
  tabs,
  typeInto,
  type Lang,
  type Tr,
} from "../helpers";

async function atHome(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
}

async function atRideDetail(lang: Lang, t: Tr) {
  await atHome(lang, t);
  await searchRides(lang, t);
  await press(t("View ride", "عرض الرحلة"));
}

async function atBooking(lang: Lang, t: Tr, index = 0) {
  await atHome(lang, t);
  await press(t("Open", "فتح"), index);
}

const page = { meta: { page: 1, pageSize: 50, hasMore: false } };

/** The driver with one upcoming ride (7) that has `requests` waiting and `bookings` on it. */
function driverWith(options: { requests?: ReturnType<typeof request>[]; bookings?: ReturnType<typeof request>[] } = {}) {
  const ride = driverRide({ counts: { pending: options.requests?.length ?? 0, accepted: options.bookings?.length ?? 0, onBoard: 0 } });
  mockApi.on("GET /rides/mine", 200, { data: [rideSummary(ride)], meta: { page: 1, pageSize: 20, hasMore: false } });
  mockApi.on("GET /rides/{id}", 200, { data: ride });
  mockApi.on("GET /rides/{id}/requests", 200, { data: options.requests ?? [] });
  mockApi.on("GET /rides/{id}/bookings", 200, { data: options.bookings ?? [] });
  return ride;
}

async function atDriverHome(lang: Lang, t: Tr) {
  await atHome(lang, t);
  await openTab(tabs.settings(t));
  await press(rows.switchRole(t));
}

describe("Z. The booking handshake", () => {
  forLangs("Z1", "search asks for the places and the day; the day and time sheet (the driver's) runs from now to 7 days ahead", async ({ lang, t }) => {
    await atHome(lang, t);
    await searchRides(lang, t);
    const query = mockApi.calls("GET /rides/search")[0]?.query;
    expect(query).toEqual({ pickupLng: "35.9066", pickupLat: "31.964", dropoffLng: "35.873", dropoffLat: "32.014", date: "2026-12-12" });
    // the same sheet as the driver's departure: day chips from today to 7 days ahead, nothing beyond, and the three wheels
    const chip = (iso: string) =>
      new Intl.DateTimeFormat(lang === "ar" ? "ar-JO-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric" }).format(new Date(`${iso}T12:00:00`));
    const field = t("Day and time", "اليوم والوقت");
    await pressLabel(field);
    expect(screen.getByRole("radio", { name: chip("2026-12-19") })).toBeTruthy();
    expect(screen.queryByRole("radio", { name: chip("2026-12-20") })).toBeNull();
    // earlier than now today cannot be chosen
    expect(screen.getByRole("radio", { name: t("Hour 9", "الساعة 9") })).toBeDisabled();
    await press(t("Cancel", "إلغاء"));
    await pickDateTime(t, field, new Date(2026, 11, 15, 18, 30));
    await press(t("Search rides", "ابحث عن رحلات"));
    // the backend searches by day only: the time is not sent
    expect(mockApi.calls("GET /rides/search").at(-1)?.query).toEqual({ ...query, date: "2026-12-15" });
  });

  forLangs("Z1d", "the chosen time orders that day's rides, the nearest first", async ({ lang, t }) => {
    const named = (rideId: number, name: string, departureAt: string) => searchItem({ rideId, departureAt, driver: { ...searchItem().driver, fullName: name } });
    mockApi.on("GET /rides/search", 200, {
      data: { rides: [named(1, "Morning Driver", "2026-12-15T05:00:00.000Z"), named(2, "Evening Driver", "2026-12-15T15:00:00.000Z")], alternativeTimes: [], nearby: [] },
    });
    await atHome(lang, t);
    await searchRides(lang, t);
    const order = () => screen.getAllByText(/Morning Driver|Evening Driver/).map((node) => node.props.children);
    expect(order()).toEqual(["Morning Driver", "Evening Driver"]); // no time chosen: the backend's order
    await pickDateTime(t, t("Day and time", "اليوم والوقت"), new Date(2026, 11, 15, 17, 0));
    await press(t("Search rides", "ابحث عن رحلات"));
    expect(order()).toEqual(["Evening Driver", "Morning Driver"]);
  });

  forLangs("Z1b", "with nothing that day the later rides on the route are offered; with none at all it says so", async ({ lang, t }) => {
    mockApi.on("GET /rides/search", 200, { data: { rides: [], alternativeTimes: [searchItem({ rideId: 9 })], nearby: [] } });
    await atHome(lang, t);
    await searchRides(lang, t);
    expect(hasText(t("No ride passes near both of your points that day", "لا توجد رحلة تمر قرب نقطتيك في ذلك اليوم"))).toBe(true);
    expect(hasText(t("Your exact route, another day", "مسارك نفسه في يوم آخر"))).toBe(true);
    expect(hasText("Layla Haddad")).toBe(true);
    mockApi.on("GET /rides/search", 200, { data: { rides: [], alternativeTimes: [], nearby: [] } });
    await press(t("Search rides", "ابحث عن رحلات"));
    expect(hasText(t("No ride goes your way in the next 7 days. Try another day, or move the pick-up or drop-off.", "لا توجد رحلة في اتجاهك خلال الأيام السبعة القادمة. جرّب يوماً آخر أو غيّر نقطة الانطلاق أو الوجهة."))).toBe(true);
    expect(hasText("Layla Haddad")).toBe(false);
  });

  forLangs("Z1c", "a refused search is explained", async ({ lang, t }) => {
    mockApi.on("GET /rides/search", 422, apiError("DATE_OUT_OF_RANGE"));
    await atHome(lang, t);
    await searchRides(lang, t);
    expect(hasText(t("Choose a day from today up to 7 days ahead.", "اختر يوماً من اليوم حتى 7 أيام قادمة."))).toBe(true);
  });

  forLangs("Z2", "ride details: the driver's profile and reviews, the vehicle, the deposit; the map shows the route", async ({ lang, t }) => {
    await atRideDetail(lang, t);
    expect(mockApi.calls("GET /rides/7")).toHaveLength(1);
    expect(mockApi.calls("GET /users/21/profile")).toHaveLength(1);
    expect(hasText("Layla Haddad")).toBe(true);
    expect(hasText(/★ Great ride, very clean car|★★★★★ Great ride, very clean car/)).toBe(true);
    expect(hasText(/1\.00 JOD deposit|عربوناً بقيمة 1\.00 دينار/)).toBe(true);
    expect(hasText(place("Abdali", lang).address)).toBe(true);
  });

  forLangs("Z2b", "'Request to join' sends the ride, the two places and the way to pay, then opens the pending booking with the time left", async ({ lang, t }) => {
    await atRideDetail(lang, t);
    await pressRole("radio", t("Cash", "نقداً"));
    await press(t("Request to join", "طلب الانضمام"));
    const sent = mockApi.calls("POST /bookings");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ rideId: 7, pickup: place("Abdali", lang), dropoff: place("University", lang), paymentMethod: "cash" });
    expect(isAt.booking(t)).toBe(true);
    expect(hasText(t("Waiting for the driver. Time left: 12 h 0 min.", "بانتظار السائق. الوقت المتبقي: 12 س 0 د."))).toBe(true);
  });

  forLangs("Z2c", "each refusal of a request is shown in words and nothing opens", async ({ lang, t }) => {
    await atRideDetail(lang, t);
    const cases: [Parameters<typeof apiError>[0], number, string][] = [
      ["RIDE_NOT_AVAILABLE", 409, t("This ride is no longer available.", "لم تعد هذه الرحلة متاحة.")],
      ["OWN_RIDE", 422, t("You cannot book your own ride.", "لا يمكنك حجز رحلتك الخاصة.")],
      ["DEPARTURE_TOO_SOON", 422, t("This ride leaves in less than 60 minutes. Choose a later one.", "تغادر هذه الرحلة خلال أقل من 60 دقيقة. اختر رحلة أبعد.")],
      ["ALREADY_REQUESTED", 409, t("You already have a request or a booking on this ride.", "لديك طلب أو حجز على هذه الرحلة بالفعل.")],
      ["ROUTE_DOES_NOT_MATCH", 422, t("This ride does not pass near your pick-up and drop-off.", "لا تمر هذه الرحلة قرب موقع الانطلاق والوجهة.")],
      ["TOO_MANY_PENDING_REQUESTS", 422, t("You already have 3 requests waiting for an answer. Wait for one or cancel one.", "لديك 3 طلبات بانتظار الرد. انتظر أحدها أو ألغِ طلباً.")],
      ["SCHEDULE_OVERLAP", 422, t("This ride overlaps another ride or an accepted booking of yours.", "تتداخل هذه الرحلة مع رحلة أخرى أو حجز مقبول لديك.")],
    ];
    for (const [code, status, text] of cases) {
      mockApi.on("POST /bookings", status, apiError(code));
      await press(t("Request to join", "طلب الانضمام"));
      expect(hasText(text)).toBe(true);
      expect(isAt.rideDetail(t)).toBe(true);
    }
  });

  forLangs("Z2d", "a balance too low for the deposit links to the wallet", async ({ lang, t }) => {
    await atRideDetail(lang, t);
    for (const code of ["INSUFFICIENT_BALANCE", "NEGATIVE_BALANCE"] as const) {
      mockApi.on("POST /bookings", 422, apiError(code));
      await press(t("Request to join", "طلب الانضمام"));
      await press(t("Open wallet", "فتح المحفظة"));
      expect(isAt.wallet(t)).toBe(true);
      await arrowBack(t);
    }
  });

  forLangs("Z3", "an accepted booking shows the vehicle and the plate and opens the chat", async ({ lang, t }) => {
    await atBooking(lang, t, 1);
    expect(hasText("Sam Khoury")).toBe(true);
    expect(hasText("12-34567")).toBe(true);
    expect(hasText(t("The driver accepted. Your seat is booked.", "قبل السائق طلبك. تم حجز مقعدك."))).toBe(true);
    expect(hasText(t("Message driver", "مراسلة السائق"))).toBe(true);
  });

  forLangs("Z3b", "rejected, expired and cancelled bookings say why", async ({ lang, t }) => {
    const ended: [ReturnType<typeof booking>, string][] = [
      [booking({ status: "rejected", reasonCode: "PICKUP_TOO_FAR" }), t("Your pick-up is too far from the route", "موقع انطلاقك بعيد عن المسار")],
      [booking({ status: "rejected", reasonCode: "RIDE_FULL" }), t("The ride filled up", "امتلأت الرحلة")],
      [booking({ status: "expired" }), t("Nobody answered in time.", "لم يرد أحد في الوقت المناسب.")],
      [booking({ status: "cancelled", cancelledBy: "driver", reasonCode: "EMERGENCY" }), t("An emergency", "حالة طارئة")],
    ];
    await atHome(lang, t);
    for (const [item, text] of ended) {
      mockApi.on("GET /bookings/31", 200, { data: item });
      await press(t("Open", "فتح"), 0);
      expect(hasText(text)).toBe(true);
      // an ended booking offers no cancel and no chat
      expect(hasText(t("Cancel booking", "إلغاء الحجز"))).toBe(false);
      expect(hasText(t("Message driver", "مراسلة السائق"))).toBe(false);
      await arrowBack(t);
    }
  });

  forLangs("Z4", "the booking follows booking:updated, a booking notification, a reconnect and returning to the app", async ({ lang, t }) => {
    await atBooking(lang, t, 0);
    expect(hasText(t("Pending", "قيد الانتظار"))).toBe(true);
    const calls = () => mockApi.calls("GET /bookings/31").length;
    expect(calls()).toBe(1);
    mockApi.on("GET /bookings/31", 200, { data: acceptedBooking({ id: 31, rideId: 7 }) });
    await serverEmit("booking:updated", { bookingId: 31, status: "accepted", paymentStatus: "unpaid" });
    expect(calls()).toBe(2);
    expect(hasText(t("The driver accepted. Your seat is booked.", "قبل السائق طلبك. تم حجز مقعدك."))).toBe(true);
    // a notification of the booking family
    await serverEmit("notification", { type: "BOOKING_ACCEPTED", params: { bookingId: "31", rideId: "7" }, at: "2026-12-12T07:00:00.000Z" });
    expect(calls()).toBe(3);
    // the socket comes back after a loss: what was missed is read again over REST
    const socket = mockSockets.last();
    await act(async () => {
      socket?.deliver("connect");
    });
    await act(async () => {
      socket?.deliver("connect");
    });
    await settle();
    expect(calls()).toBe(4);
  });

  forLangs("Z4b", "returning to the app (foreground) reloads the booking", async ({ lang, t }) => {
    // the preset's AppState is a jest.fn that answers a subscription; the test swaps it for one that keeps the listeners
    const listeners: ((state: string) => void)[] = [];
    const original = AppState.addEventListener;
    AppState.addEventListener = ((_event: string, handler: (state: string) => void) => {
      listeners.push(handler);
      return { remove: () => undefined };
    }) as never;
    try {
      await atBooking(lang, t, 0);
      const before = mockApi.calls("GET /bookings/31").length;
      await act(async () => {
        listeners.forEach((listener) => listener("background"));
      });
      expect(mockApi.calls("GET /bookings/31").length).toBe(before);
      await act(async () => {
        listeners.forEach((listener) => listener("active"));
      });
      await settle();
      expect(mockApi.calls("GET /bookings/31").length).toBeGreaterThan(before);
    } finally {
      AppState.addEventListener = original;
    }
  });

  forLangs("Z5", "wallet or cash can change until the fare is paid; a locked method is explained", async ({ lang, t }) => {
    await atBooking(lang, t, 0);
    await pressRole("radio", t("Cash", "نقداً"));
    expect(mockApi.calls("PATCH /bookings/31/payment-method")[0]?.body).toEqual({ paymentMethod: "cash" });
    expect(screen.getByRole("radio", { name: t("Cash", "نقداً"), selected: true })).toBeTruthy();
    mockApi.on("PATCH /bookings/{id}/payment-method", 409, apiError("PAYMENT_METHOD_LOCKED"));
    await pressRole("radio", t("Wallet", "المحفظة"));
    expect(hasText(t("The way to pay cannot change any more.", "لم يعد بالإمكان تغيير طريقة الدفع."))).toBe(true);
  });

  forLangs("Z5b", "a paid booking shows how it was paid and no choice", async ({ lang, t }) => {
    mockApi.on("GET /bookings/31", 200, { data: booking({ status: "completed", paymentStatus: "paid", fare: "0.34", paymentMethod: "wallet" }) });
    await atBooking(lang, t, 0);
    expect(screen.queryByRole("radio", { name: t("Cash", "نقداً") })).toBeNull();
    expect(hasText(t("0.34 JOD", "0.34 دينار"))).toBe(true);
  });

  forLangs("Z5c", "cancel: the free preview first, then the confirmation cancels it", async ({ lang, t }) => {
    await atBooking(lang, t, 0);
    await press(t("Cancel booking", "إلغاء الحجز"));
    expect(mockApi.calls("GET /bookings/31/cancellation-preview")).toHaveLength(1);
    expect(hasText(t("It is free. Your deposit goes back to your wallet.", "الإلغاء مجاني. يعود عربونك إلى محفظتك."))).toBe(true);
    expect(mockApi.calls("POST /bookings/31/cancel")).toHaveLength(0);
    await press(t("Cancel the booking", "إلغاء الحجز"));
    expect(mockApi.calls("POST /bookings/31/cancel")).toHaveLength(1);
    expect(hasText(t("Cancelled", "ملغاة"))).toBe(true);
  });

  forLangs("Z5d", "a late cancellation says the deposit goes to the driver; keeping the booking sends nothing", async ({ lang, t }) => {
    mockApi.on("GET /bookings/{id}/cancellation-preview", 200, { data: { cancellable: true, free: false, rule: "late", depositAtRisk: "1.00" } });
    await atBooking(lang, t, 1);
    await press(t("Cancel booking", "إلغاء الحجز"));
    expect(hasText(t("It is late, so the 1.00 JOD deposit goes to the driver.", "الإلغاء متأخر، لذلك يذهب عربون 1.00 دينار إلى السائق."))).toBe(true);
    await press(t("Keep the booking", "الإبقاء على الحجز"));
    expect(mockApi.calls("POST /bookings/32/cancel")).toHaveLength(0);
    mockApi.on("POST /bookings/{id}/cancel", 409, apiError("CANNOT_CANCEL"));
    await press(t("Cancel booking", "إلغاء الحجز"));
    await press(t("Cancel the booking", "إلغاء الحجز"));
    expect(hasText(t("This booking can no longer be cancelled.", "لم يعد بالإمكان إلغاء هذا الحجز."))).toBe(true);
  });

  forLangs("Z6", "Home follows booking:updated and a booking notification", async ({ lang, t }) => {
    await atHome(lang, t);
    expect(mockApi.calls("GET /bookings/mine")).toHaveLength(1);
    mockApi.on("GET /bookings/mine", 200, { data: [], ...page });
    await serverEmit("booking:updated", { bookingId: 31, status: "rejected", paymentStatus: "unpaid" });
    expect(mockApi.calls("GET /bookings/mine")).toHaveLength(2);
    expect(hasText(t("You have no active bookings. Find a ride above.", "ليس لديك حجوزات نشطة. ابحث عن رحلة من الأعلى."))).toBe(true);
    await serverEmit("notification", { type: "BOOKING_REJECTED", params: { bookingId: "31" }, at: "2026-12-12T07:00:00.000Z" });
    expect(mockApi.calls("GET /bookings/mine")).toHaveLength(3);
  });

  forLangs("Z7", "a booking notification opens that booking; a request notification opens Passenger requests (driver)", async ({ lang, t }) => {
    await atHome(lang, t);
    await serverEmit("notification", { type: "BOOKING_ACCEPTED", params: { bookingId: "32", rideId: "8" }, at: "2026-12-12T07:00:00.000Z" });
    await pressLabel(t("Notifications", "الإشعارات"));
    await press(t("Your request was accepted. Chat with your driver now.", "تم قبول طلبك. يمكنك الآن مراسلة السائق."));
    expect(isAt.booking(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/32")).toHaveLength(1);
    // the real backend sends the ids as numbers
    await arrowBack(t);
    await arrowBack(t);
    await serverEmit("notification", { type: "BOOKING_REJECTED", params: { bookingId: 31, rideId: 7, reason: "RIDE_FULL" }, at: "2026-12-12T07:00:00.000Z" });
    await pressLabel(t("Notifications", "الإشعارات"));
    await press(t("Your request was declined", "تم رفض طلبك"));
    expect(isAt.booking(t)).toBe(true);
    expect(mockApi.calls("GET /bookings/31")).toHaveLength(1);
  });

  // a request is opened from its card: the chat with the passenger (open while pending, backend F54), with the details and Accept / Reject on top
  const openRequest = async (pending: ReturnType<typeof request>, messages: ReturnType<typeof chatMessage>[] = []) => {
    mockApi.on("GET /bookings/{id}", 200, { data: pending });
    mockApi.on("GET /bookings/{id}/messages", 200, { data: messages, meta: { chatOpen: true } });
    await press("Nour Aziz");
  };

  forLangs("Z8m", "the driver's Messages has two sections: the accepted passengers, and the requests as cards with their count; a request card opens the request page", async ({ lang, t }) => {
    driverWith({ requests: [request({ id: 51 })], bookings: [request({ id: 61, status: "accepted", chatOpen: true })] });
    await atDriverHome(lang, t);
    expect(hasText(t("Open accepted-ride messages", "فتح رسائل الرحلة المقبولة"))).toBe(false);
    await openTab(tabs.messages(t));
    // Passengers first: the accepted passenger's conversation
    expect(screen.getByRole("button", { name: t("Passengers", "الركاب"), selected: true })).toBeTruthy();
    expect(hasText("Nour Aziz")).toBe(true);
    expect(hasText(t("Accept", "قبول"))).toBe(false);
    // the Requests section shows how many are waiting, and the request as a card (no buttons on the card)
    expect(hasText("1")).toBe(true);
    await pressLabel(t("Requests", "الطلبات"));
    expect(hasText(t("12 h 0 min left", "متبقي 12 س 0 د"))).toBe(true);
    expect(hasText(t("Accept", "قبول"))).toBe(false);
    // the card opens the chat with this passenger: the name on top, Accept and Reject under it, then the messages and the message box
    await openRequest(request({ id: 51 }), [chatMessage({ id: 1, senderId: 41, body: "Can you pick me up at the gate?" })]);
    expect(hasText("Nour Aziz")).toBe(true);
    expect(hasText(t("Fare for this passenger", "أجرة هذا الراكب"))).toBe(true);
    expect(hasText(t("Accept", "قبول"))).toBe(true);
    expect(hasText(t("Reject", "رفض"))).toBe(true);
    expect(hasText("Can you pick me up at the gate?")).toBe(true);
    expect(hasLabel(t("Message", "الرسالة"))).toBe(true);
    // the driver answers in the chat before deciding
    mockApi.on("POST /bookings/{id}/messages", 201, { data: chatMessage({ id: 2, senderId: 1, mine: true, body: "Yes, see you there" }) });
    await typeInto(t("Message", "الرسالة"), "Yes, see you there");
    await pressLabel(t("Send message", "إرسال الرسالة"));
    expect(mockApi.calls("POST /bookings/51/messages")[0]?.body).toEqual({ body: "Yes, see you there" });
    expect(hasText("Yes, see you there")).toBe(true);
    // accepting keeps the chat and removes the two buttons
    mockApi.on("GET /bookings/{id}", 200, { data: request({ id: 51, status: "accepted", chatOpen: true }) });
    await press(t("Accept", "قبول"));
    expect(mockApi.calls("POST /bookings/51/accept")).toHaveLength(1);
    expect(hasLabel(t("Message", "الرسالة"))).toBe(true);
    expect(hasText(t("Accept", "قبول"))).toBe(false);
  });

  forLangs("Z8","Passenger requests lists the waiting requests as cards (the passenger, the points, the time left); the card opens the request page", async ({ lang, t }) => {
    driverWith({ requests: [request({ id: 51 })] });
    await atDriverHome(lang, t);
    await press(t("Manage requests", "إدارة الطلبات"));
    expect(hasText("Nour Aziz")).toBe(true);
    expect(hasText("★ 4.9 (18)")).toBe(true);
    expect(hasText(t("12 h 0 min left", "متبقي 12 س 0 د"))).toBe(true);
    expect(hasText(place("Abdali", "en").address) || hasText(place("Abdali", "ar").address)).toBe(true);
    expect(hasText(t("Accept", "قبول"))).toBe(false);
    await openRequest(request({ id: 51 }));
    expect(hasText(t("Accept", "قبول"))).toBe(true);
    driverWith({ requests: [] });
    await press(t("Accept", "قبول"));
    expect(mockApi.calls("POST /bookings/51/accept")).toHaveLength(1);
  });

  forLangs("Z8b", "reject asks for a reason code and sends it, then returns to the list", async ({ lang, t }) => {
    driverWith({ requests: [request({ id: 51 })] });
    await atDriverHome(lang, t);
    await press(t("Manage requests", "إدارة الطلبات"));
    await openRequest(request({ id: 51 }));
    await press(t("Reject", "رفض"));
    expect(mockApi.calls("POST /bookings/51/reject")).toHaveLength(0);
    driverWith({ requests: [] });
    await press(t("Pick-up too far", "الانطلاق بعيد"));
    expect(mockApi.calls("POST /bookings/51/reject")[0]?.body).toEqual({ reasonCode: "PICKUP_TOO_FAR" });
    expect(hasText(t("No requests are waiting for you.", "لا توجد طلبات بانتظارك."))).toBe(true);
  });

  forLangs("Z8c", "RIDE_FULL and REQUEST_EXPIRED are explained on the request page", async ({ lang, t }) => {
    driverWith({ requests: [request({ id: 51 })] });
    await atDriverHome(lang, t);
    await press(t("Manage requests", "إدارة الطلبات"));
    await openRequest(request({ id: 51 }));
    for (const [code, text] of [["RIDE_FULL", t("The ride is full.", "الرحلة ممتلئة.")], ["REQUEST_EXPIRED", t("This request expired.", "انتهت صلاحية هذا الطلب.")]] as const) {
      mockApi.on("POST /bookings/{id}/accept", 409, apiError(code));
      await press(t("Accept", "قبول"));
      expect(hasText(text)).toBe(true);
    }
  });

  forLangs("Z8d", "a new request arrives live (BOOKING_REQUEST_RECEIVED) and the screen reloads", async ({ lang, t }) => {
    driverWith({ requests: [] });
    await atDriverHome(lang, t);
    await press(t("Manage requests", "إدارة الطلبات"));
    expect(isAt.requests(t)).toBe(true);
    driverWith({ requests: [request({ id: 52 })] });
    await serverEmit("notification", { type: "BOOKING_REQUEST_RECEIVED", params: { bookingId: "52", rideId: "7", passengerName: "Nour Aziz", departure: "14 Dec" }, at: "2026-12-12T07:00:00.000Z" });
    expect(hasText("Nour Aziz")).toBe(true);
  });

  forLangs("Z9", "My ride lists the accepted passengers; Remove shows the cost, asks a reason and sends it", async ({ lang, t }) => {
    // accepted 5 minutes ago: free
    driverWith({ bookings: [request({ id: 61, status: "accepted", acceptedAt: "2026-12-12T06:55:00.000Z", chatOpen: true })] });
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    expect(hasText("Nour Aziz")).toBe(true);
    await press(t("Remove", "إزالة"));
    expect(hasText(t("Free: it is within 10 minutes of the acceptance. The deposit goes back to the passenger.", "مجاني: ضمن 10 دقائق من القبول. يعود العربون إلى الراكب."))).toBe(true);
    mockApi.on("POST /bookings/{id}/remove", 200, { data: { booking: request({ id: 61, status: "cancelled" }), late: false, compensation: "0.00" } });
    driverWith({ bookings: [] });
    await press(t("Emergency", "حالة طارئة"));
    expect(mockApi.calls("POST /bookings/61/remove")[0]?.body).toEqual({ reasonCode: "EMERGENCY" });
    expect(hasText(t("The passenger was removed. No cost.", "تمت إزالة الراكب دون تكلفة."))).toBe(true);
  });

  forLangs("Z9b", "removing a passenger accepted long ago says the compensation first", async ({ lang, t }) => {
    driverWith({ bookings: [request({ id: 61, status: "accepted", acceptedAt: "2026-12-12T05:00:00.000Z" })] });
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Remove", "إزالة"));
    expect(hasText(t("Late: you pay the passenger 1.00 JOD compensation, and the deposit goes back to them.", "متأخر: تدفع للراكب تعويضاً بقيمة 1.00 دينار ويعود العربون إليه."))).toBe(true);
    mockApi.on("POST /bookings/{id}/remove", 200, { data: { booking: request({ id: 61, status: "cancelled" }), late: true, compensation: "1.00" } });
    await press(t("Passenger unreachable", "تعذّر الوصول إلى الراكب"));
    expect(hasText(t("The passenger was removed. 1.00 JOD compensation was paid.", "تمت إزالة الراكب ودُفع تعويض 1.00 دينار."))).toBe(true);
  });

  forLangs("Z9c", "My ride reloads its counts when a request arrives", async ({ lang, t }) => {
    driverWith({});
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    const before = mockApi.calls("GET /rides/7").length;
    await serverEmit("notification", { type: "BOOKING_REQUEST_RECEIVED", params: { bookingId: "52", rideId: "7" }, at: "2026-12-12T07:00:00.000Z" });
    expect(mockApi.calls("GET /rides/7").length).toBe(before + 1);
    await serverEmit("booking:updated", { bookingId: 52, status: "pending", paymentStatus: "unpaid" });
    expect(mockApi.calls("GET /rides/7").length).toBe(before + 2);
  });
});
