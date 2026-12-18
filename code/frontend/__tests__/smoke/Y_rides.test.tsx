/**
 * Section Y: places, the map and offering rides (integration Phase 6; UC-12, UC-13, UC-22, UC-24, FR14, FR18, FR24).
 * The server is the mock route table (addresses, routes and the driver's rides); the map and the phone's location are the
 * fakes of __tests__/mockDevice.tsx. The clock is 12 Dec 2026, 10:00 in Jordan.
 *
 * Y1  Driver home lists the upcoming rides and opens one
 * Y2  the map picker (step 1): the phone's position, the address of the center, dragging, tapping, the search, the refusals
 * Y3  confirming the start opens the destination; Back (arrow and phone key) returns a step with the start kept
 * Y4  the route review (step 3): distance, time, estimated fare, the road line; no line when there is no route
 * Y5  stops: picked on the map, up to 5, changed, removed, in order
 * Y6  the details' validation (step 4), in order, and nothing is sent
 * Y7  publishing: the request, the new ride in the list, the draft cleared
 * Y8  the server's refusals, in words
 * Y9  publishing is blocked by a low balance or a waiting vehicle change
 * Y10 My ride: the details; edit through the map steps before an acceptance, only the seats after it
 * Y11 cancel: the cost first, then a reason
 * Y12 `ride:updated` reloads the ride; the driver Map tab shows the next ride
 */
import { describe, expect } from "@jest/globals";
import { apiError, driverProfile, driverRide, place, wallet } from "../apiFixtures";
import { act, screen } from "@testing-library/react-native";
import {
  arrowBack,
  choosePlace,
  dragMap,
  forLangs,
  hardwareBack,
  hasText,
  isAt,
  isDisabled,
  login,
  mockApi,
  pickDateTime,
  mockLocation,
  mockMaps,
  openTab,
  planRide,
  press,
  pressLabel,
  rideSteps,
  rows,
  serverEmit,
  startApp,
  tabs,
  tapMap,
  typeInto,
  valueOfLabel,
  wait,
  type Lang,
  type Tr,
} from "../helpers";

const L = {
  stop: (t: Tr, n: number) => t(`Stop ${n}`, `المحطة ${n}`),
  departure: (t: Tr) => t("Departure", "المغادرة"),
  seats: (t: Tr) => t("Seats", "المقاعد"),
  addStop: (t: Tr) => t("Add a stop (optional)", "إضافة محطة (اختياري)"),
  publish: (t: Tr) => t("Publish ride", "نشر الرحلة"),
};

const DEPARTURE = new Date("2026-12-14T07:30:00Z");

async function atDriverHome(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await openTab(tabs.settings(t));
  await press(rows.switchRole(t));
}

/** Steps 1-3 (start at the phone, destination by search), then the departure and the seats on step 4. */
async function fillRide(lang: Lang, t: Tr, seats = "2") {
  await planRide(lang, t);
  await press(rideSteps.continue(t));
  await pickDateTime(t, L.departure(t), DEPARTURE);
  await typeInto(L.seats(t), seats);
}

/** An edit of a ride whose places can change: the start and the destination as they are, the route, then the details. */
async function walkEdit(t: Tr) {
  await press(rideSteps.confirmStart(t));
  await press(rideSteps.confirmEnd(t));
  await press(rideSteps.continue(t));
}

const withRide = (ride = driverRide()) => {
  mockApi.on("GET /rides/mine", 200, { data: [{ id: ride.id, status: ride.status, startAddress: ride.start.address, endAddress: ride.end.address, stops: ride.stops, departureAt: ride.departureAt, estDurationMin: ride.estDurationMin, estArrivalAt: ride.estArrivalAt, ratePerKm: ride.ratePerKm, vehicleType: ride.vehicleType, seatsTotal: ride.seatsTotal, seatsAvailable: ride.seatsAvailable }], meta: { page: 1, pageSize: 20, hasMore: false } });
  mockApi.on("GET /rides/{id}", 200, { data: ride });
  // an edit changes the seats or the departure; a cancel makes the ride cancelled
  mockApi.on("PATCH /rides/{id}", (request) => {
    const body = request.body as { seats?: number; departureAt?: string };
    if (body.seats !== undefined) {
      ride.seatsAvailable += body.seats - ride.seatsTotal;
      ride.seatsTotal = body.seats;
    }
    if (body.departureAt) ride.departureAt = body.departureAt;
    return { status: 200, body: { data: ride } };
  });
  mockApi.on("POST /rides/{id}/cancel", () => ({ status: 200, body: { data: { ride: { ...ride, status: "cancelled" }, late: false, compensatedBookingIds: [], cancelledPendingIds: [] } } }));
  return ride;
};

describe("Y. Places, the map and offering rides", () => {
  forLangs("Y1", "Driver home lists the upcoming rides; Open shows My ride with the map", async ({ lang, t }) => {
    withRide();
    await atDriverHome(lang, t);
    expect(hasText(place("Abdali").address)).toBe(true);
    expect(hasText(t("3 of 3 seats free", "3 من 3 مقاعد شاغرة"))).toBe(true);
    expect(hasText(t("Available", "متاحة"))).toBe(true);
    await press(t("Open", "فتح"));
    expect(isAt.driverRide(t)).toBe(true);
    expect(mockApi.calls("GET /rides/7")).toHaveLength(1);
    // the map drew the start and the destination, the route line and the OpenStreetMap tiles
    const drawn = mockMaps.drawn();
    expect(drawn.markers.map((marker) => marker.title)).toEqual(expect.arrayContaining([t("Start", "الانطلاق"), t("Destination", "الوجهة")]));
    expect(drawn.lines).toContain(2);
    expect(drawn.tiles[0]).toBe("http://api.test/api/v1/geo/tiles/{z}/{x}/{y}.png");
    expect(hasText("© OpenStreetMap contributors")).toBe(true);
  });

  forLangs("Y2", "step 1 opens the map at the phone's position, and Confirm waits until the center has an address", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    expect(isAt.pickStart(t)).toBe(true);
    // the address of the center is not known yet: Confirm is disabled
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(true);
    expect(mockLocation.asked()).toBe(1);
    expect(mockMaps.drawn().animations.at(-1)).toMatchObject({ longitude: 35.9066, latitude: 31.964 });
    await wait(450);
    expect(mockApi.calls("GET /geo/reverse").at(-1)?.query).toEqual({ lng: "35.9066", lat: "31.964", lang });
    expect(hasText(rideSteps.street(t))).toBe(true);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
    expect(mockMaps.drawn().tiles.at(-1)).toBe("http://api.test/api/v1/geo/tiles/{z}/{x}/{y}.png");
  });

  forLangs("Y2b", "dragging lifts the pin and empties the address; only the last place asked counts; a tap moves the camera", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    await wait(450);
    // while the map moves the address is "…" and Confirm is disabled
    await act(async () => mockMaps.startDrag());
    expect(hasText("…")).toBe(true);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(true);
    // two moves in a row: one request, for the place where the map stopped
    const before = mockApi.calls("GET /geo/reverse").length;
    await act(async () => mockMaps.drag(place("Shmeisani")));
    await act(async () => mockMaps.drag(place("Sweileh")));
    await wait(450);
    const asked = mockApi.calls("GET /geo/reverse").slice(before);
    expect(asked.map((call) => call.query)).toEqual([{ lng: "35.84", lat: "32.02", lang }]);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
    // a tap moves the camera there (no second pin) and asks for that address
    await tapMap(place("Shmeisani"));
    expect(mockMaps.drawn().animations.at(-1)).toMatchObject({ longitude: 35.895, latitude: 31.99 });
    expect(mockApi.calls("GET /geo/reverse").at(-1)?.query).toEqual({ lng: "35.895", lat: "31.99", lang });
  });

  forLangs("Y2c", "the map's search moves the camera to the result and names the place with it", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    await wait(450);
    const before = mockApi.calls("GET /geo/reverse").length;
    await choosePlace(rideSteps.search(t), t("Univ", "الجامع"), place("University", lang).address);
    expect(mockMaps.drawn().animations.at(-1)).toMatchObject({ longitude: 35.873, latitude: 32.014 });
    expect(hasText(place("University", lang).address)).toBe(true);
    await wait(450);
    // the result's own name is used: no reverse geocoding for it
    expect(mockApi.calls("GET /geo/reverse")).toHaveLength(before);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
  });

  forLangs("Y2d", "with no permission the map opens in central Amman without waiting; My location explains why it cannot move", async ({ lang, t }) => {
    mockLocation.answerWhenAsked = "denied";
    await atDriverHome(lang, t);
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    await wait(450);
    expect(mockApi.calls("GET /geo/reverse").at(-1)?.query).toEqual({ lng: "35.9106", lat: "31.9539", lang });
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
    expect(hasText(/Location permission was not given|لم يتم منح إذن الموقع/)).toBe(false);
    await pressLabel(rideSteps.myLocation(t));
    expect(hasText(t("Location permission was not given. Allow it in the phone settings, or search for the place.", "لم يتم منح إذن الموقع. اسمح به من إعدادات الهاتف أو ابحث عن المكان."))).toBe(true);
    // with the permission, the button moves the map to the phone
    mockLocation.set({ permission: "granted", position: { lng: 35.9, lat: 31.95 } });
    await pressLabel(rideSteps.myLocation(t));
    await wait(450);
    expect(mockMaps.drawn().animations.at(-1)).toMatchObject({ longitude: 35.9, latitude: 31.95 });
  });

  forLangs("Y2e", "outside Jordan, no address there, or the service down: a message and Confirm stays disabled", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    await wait(450);
    const cases: [number, Parameters<typeof apiError>[0], string][] = [
      [422, "OUTSIDE_JORDAN", t("EcoRide works inside Jordan only. Choose a place in Jordan.", "يعمل EcoRide داخل الأردن فقط. اختر مكاناً في الأردن.")],
      [404, "NOT_FOUND", t("There is no address here. Move the map to a street.", "لا يوجد عنوان هنا. حرّك الخريطة إلى شارع.")],
      [503, "GEOCODING_UNAVAILABLE", t("The address search is not available right now. Try again in a moment.", "خدمة البحث عن العناوين غير متاحة الآن. حاول بعد قليل.")],
    ];
    for (const [status, code, text] of cases) {
      mockApi.on("GET /geo/reverse", status, apiError(code));
      await dragMap(place("Sweileh"));
      expect(hasText(text)).toBe(true);
      expect(isDisabled(rideSteps.confirmStart(t))).toBe(true);
    }
    // the map still works: the next answer enables Confirm again
    mockApi.on("GET /geo/reverse", 200, { data: { address: rideSteps.street(t) } });
    await dragMap(place("Shmeisani"));
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
  });

  forLangs("Y3", "confirming the start opens the destination with the start pin; Back returns to the start, still chosen", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    await wait(450);
    await dragMap(place("Shmeisani"));
    await press(rideSteps.confirmStart(t));
    expect(isAt.pickEnd(t)).toBe(true);
    expect(mockMaps.drawn().markers.at(-1)).toEqual({ title: t("Start", "الانطلاق"), coordinate: { latitude: 31.99, longitude: 35.895 } });
    const asked = mockApi.calls("GET /geo/reverse").length;
    // the header arrow, then the phone's Back key: each returns one step, and the start is still the one chosen
    await arrowBack(t);
    expect(isAt.pickStart(t)).toBe(true);
    expect(hasText(rideSteps.street(t))).toBe(true);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
    await wait(450);
    expect(mockApi.calls("GET /geo/reverse")).toHaveLength(asked);
    await press(rideSteps.confirmStart(t));
    expect(await hardwareBack()).toBe(false); // handled in the app: it does not leave
    expect(isAt.pickStart(t)).toBe(true);
    expect(await hardwareBack()).toBe(false);
    expect(isAt.driverHome(t)).toBe(true);
  });

  forLangs("Y4", "the route review shows the road route, distance, time, the energy cost and the most one passenger pays; Continue opens the details", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await planRide(lang, t);
    expect(isAt.rideRoute(t)).toBe(true);
    expect(mockApi.calls("POST /geo/route")).toHaveLength(1);
    expect(mockApi.calls("POST /geo/route")[0]?.body).toEqual({ points: [{ lng: 35.9066, lat: 31.964 }, { lng: 35.873, lat: 32.014 }] });
    expect(hasText(t("8.4 km · 12 min", "8.4 km · 12 دقيقة"))).toBe(true);
    // 8.44 km at the starting electric rate of 0.025 JOD per km (F56): an energy cost of 0.21, and one passenger riding all of it pays
    // at most half, 0.1055 -> 0.10
    expect(hasText(/Energy cost of the route|تكلفة الطاقة للمسار/)).toBe(true);
    expect(hasText(/0\.21/)).toBe(true);
    expect(hasText(/0\.10/)).toBe(true);
    expect(mockMaps.drawn().lines).toContain(2);
    await press(rideSteps.continue(t));
    expect(isAt.offerRide(t)).toBe(true);
    expect(hasText(place("University", lang).address)).toBe(true);
  });

  forLangs("Y4b", "a route that cannot be found is explained, with the pins and no line, and Continue is disabled", async ({ lang, t }) => {
    mockApi.on("POST /geo/route", 422, apiError("NO_ROUTE"));
    await atDriverHome(lang, t);
    await planRide(lang, t);
    expect(hasText(t("No road route was found between these places. Check them or change a stop.", "لم يتم العثور على طريق بين هذه الأماكن. تحقق منها أو غيّر محطة."))).toBe(true);
    expect(mockMaps.drawn().lines).toEqual([]);
    expect(mockMaps.drawn().markers.map((marker) => marker.title)).toEqual(expect.arrayContaining([t("Start", "الانطلاق"), t("Destination", "الوجهة")]));
    expect(isDisabled(rideSteps.continue(t))).toBe(true);
  });

  forLangs("Y5", "stops are picked on the map, in order, up to 5; each can be changed or removed", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await planRide(lang, t);
    await press(rideSteps.addStop(t));
    expect(isAt.pickStop(t)).toBe(true);
    await wait(450);
    // a new stop opens halfway between the start and the destination
    expect(mockApi.calls("GET /geo/reverse").at(-1)?.query).toEqual({ lng: String((35.9066 + 35.873) / 2), lat: String((31.964 + 32.014) / 2), lang });
    await press(rideSteps.confirmStop(t));
    expect(isAt.rideRoute(t)).toBe(true);
    expect(hasText(L.stop(t, 1))).toBe(true);
    for (let n = 2; n <= 5; n++) {
      await press(rideSteps.addStop(t));
      await wait(450);
      await press(rideSteps.confirmStop(t));
    }
    expect(hasText(L.stop(t, 5))).toBe(true);
    expect(hasText(rideSteps.addStop(t))).toBe(false);
    await pressLabel(t("Remove stop 1", "إزالة المحطة 1"));
    expect(hasText(L.stop(t, 5))).toBe(false);
    expect(hasText(rideSteps.addStop(t))).toBe(true);
    // changing a stop opens the picker on it; the new place replaces it in the same position
    await pressLabel(t("Change stop 2", "تغيير المحطة 2"));
    expect(isAt.pickStop(t)).toBe(true);
    await choosePlace(rideSteps.search(t), t("Shm", "الشم"), place("Shmeisani", lang).address);
    await press(rideSteps.confirmStop(t));
    const body = mockApi.calls("POST /geo/route").at(-1)?.body as { points: { lng: number }[] };
    expect(body.points).toHaveLength(6);
    expect(body.points[2]?.lng).toBe(35.895);
    expect(hasText(place("Shmeisani", lang).address)).toBe(true);
  });

  forLangs("Y5b", "the route goes through the stops in order", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await planRide(lang, t);
    await press(rideSteps.addStop(t));
    await choosePlace(rideSteps.search(t), t("Shm", "الشم"), place("Shmeisani", lang).address);
    await press(rideSteps.confirmStop(t));
    const body = mockApi.calls("POST /geo/route").at(-1)?.body as { points: { lng: number }[] };
    expect(body.points.map((point) => point.lng)).toEqual([35.9066, 35.895, 35.873]);
    expect(hasText(t("16.9 km · 24 min", "16.9 km · 24 دقيقة"))).toBe(true);
    expect(mockMaps.drawn().markers.map((marker) => marker.title)).toContain(t("Stop 1", "المحطة 1"));
  });

  forLangs("Y6", "the details are checked in order and nothing is sent", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await planRide(lang, t);
    await press(rideSteps.continue(t));
    const notice = {
      departure: t("Choose the departure date and time.", "اختر تاريخ المغادرة ووقتها."),
      seats: t("Enter the seats for passengers: 1 to 3.", "أدخل مقاعد الركاب: من 1 إلى 3."),
    };
    await press(L.publish(t));
    expect(hasText(notice.departure)).toBe(true);
    // 30 minutes ahead (10:30 AM) is too soon: that hour is greyed out and does nothing
    await pickDateTime(t, L.departure(t), new Date(Date.now() + 30 * 60_000), { confirm: false });
    expect(screen.getByRole("radio", { name: t("Hour 10", "الساعة 10") })).toBeDisabled();
    await press(t("Cancel", "إلغاء"));
    // 8 days ahead is too far: nothing on that day can be chosen and Confirm stays off
    await pickDateTime(t, L.departure(t), new Date(Date.now() + 8 * 24 * 60 * 60_000), { confirm: false });
    expect(screen.getByRole("button", { name: t("Confirm", "تأكيد") })).toBeDisabled();
    await press(t("Cancel", "إلغاء"));
    await press(L.publish(t));
    expect(hasText(notice.departure)).toBe(true);
    await pickDateTime(t, L.departure(t), DEPARTURE);
    // the seats: a whole number from 1 to the vehicle's seats minus the driver (4 - 1)
    for (const bad of ["", "   ", "abc", "0", "-1", "2.5", "4", "9"]) {
      await typeInto(L.seats(t), bad);
      await press(L.publish(t));
      expect(hasText(notice.seats)).toBe(true);
    }
    expect(mockApi.calls("POST /rides")).toHaveLength(0);
  });

  forLangs("Y7", "publishing sends the ride, opens Driver home with the new ride and clears the draft", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await planRide(lang, t);
    await press(rideSteps.addStop(t));
    await choosePlace(rideSteps.search(t), t("Shm", "الشم"), place("Shmeisani", lang).address);
    await press(rideSteps.confirmStop(t));
    await press(rideSteps.continue(t));
    await pickDateTime(t, L.departure(t), DEPARTURE);
    await typeInto(L.seats(t), "3");
    await press(L.publish(t));
    const sent = mockApi.calls("POST /rides");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({
      // the start is the phone's position, named by the reverse geocoding
      start: { address: rideSteps.street(t), lng: 35.9066, lat: 31.964 },
      end: place("University", lang),
      stops: [place("Shmeisani", lang)],
      departureAt: "2026-12-14T07:30:00.000Z",
      seats: 3,
    });
    expect(isAt.driverHome(t)).toBe(true);
    expect(hasText(t("Your ride is published.", "تم نشر رحلتك."))).toBe(true);
    // the draft is empty for the next ride: the start is looked up again
    await press(t("Create new ride", "إنشاء رحلة جديدة"));
    expect(isAt.pickStart(t)).toBe(true);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(true);
  });

  forLangs("Y8", "each refusal of the server is shown in words and the draft stays", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await fillRide(lang, t);
    const cases: [Parameters<typeof apiError>[0], string][] = [
      ["SCHEDULE_OVERLAP", t("This ride overlaps another ride or an accepted booking of yours.", "تتداخل هذه الرحلة مع رحلة أخرى أو حجز مقبول لديك.")],
      ["ACTIVE_RIDE_LIMIT", t("You already have 4 active rides. Finish or cancel one first.", "لديك 4 رحلات نشطة بالفعل. أنهِ إحداها أو ألغِها أولاً.")],
      ["STOP_DETOUR_TOO_LONG", t("A stop adds more than 15 km to the route. Choose a stop closer to the way.", "إحدى المحطات تضيف أكثر من 15 كم إلى المسار. اختر محطة أقرب إلى الطريق.")],
      ["RIDE_AFTER_REVERIFICATION", t("The ride leaves after your documents expire. Send renewed documents or choose an earlier day.", "تغادر الرحلة بعد انتهاء وثائقك. أرسل وثائق مجددة أو اختر يوماً أبكر.")],
      ["ROUTING_UNAVAILABLE", t("The route service is not available right now. Try again in a moment.", "خدمة المسارات غير متاحة الآن. حاول بعد قليل.")],
      ["VEHICLE_CHANGE_PENDING", t("A vehicle change is already waiting for review.", "هناك تغيير للمركبة بانتظار المراجعة بالفعل.")],
    ];
    for (const [code, text] of cases) {
      mockApi.on("POST /rides", code === "ROUTING_UNAVAILABLE" ? 503 : 422, apiError(code));
      await press(L.publish(t));
      expect(hasText(text)).toBe(true);
      expect(isAt.offerRide(t)).toBe(true);
    }
    expect(hasText(rideSteps.street(t))).toBe(true);
    expect(valueOfLabel(L.seats(t))).toBe("2");
  });

  forLangs("Y8b", "a balance under the driver minimum is explained with a link to the wallet", async ({ lang, t }) => {
    await atDriverHome(lang, t);
    await fillRide(lang, t);
    mockApi.on("POST /rides", 422, apiError("BALANCE_BELOW_DRIVER_MINIMUM", { required: "5.00", available: "2.00" }));
    await press(L.publish(t));
    expect(hasText(t("Your available balance is below the driver minimum. Top up your wallet to offer a ride.", "رصيدك المتاح أقل من الحد الأدنى للسائق. اشحن محفظتك لعرض رحلة."))).toBe(true);
    await press(t("Charge account", "شحن المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
  });

  forLangs("Y9", "a balance under the minimum is explained on the details and publishing is disabled", async ({ lang, t }) => {
    mockApi.on("GET /wallet", 200, { data: wallet({ available: "2.00", canOfferRides: false }) });
    await atDriverHome(lang, t);
    await fillRide(lang, t);
    expect(hasText(t("Your available balance is below the driver minimum, so you cannot offer a ride yet. Top up your wallet first.", "رصيدك المتاح أقل من الحد الأدنى للسائق، لذلك لا يمكنك عرض رحلة بعد. اشحن محفظتك أولاً."))).toBe(true);
    await press(L.publish(t));
    expect(mockApi.calls("POST /rides")).toHaveLength(0);
    await press(t("Charge account", "شحن المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
  });

  forLangs("Y9b", "a vehicle change waiting for review blocks new rides", async ({ lang, t }) => {
    mockApi.on("GET /driver/profile", 200, { data: driverProfile({ pendingVehicle: { plateNumber: "99-99999", model: "Tesla 3", color: "Red", type: "electric", seatCapacity: 5 }, pendingItem: "vehicle_change" }) });
    await atDriverHome(lang, t);
    await fillRide(lang, t);
    expect(hasText(t("A vehicle change is waiting for review. You cannot offer new rides until it is decided.", "تغيير المركبة بانتظار المراجعة. لا يمكنك عرض رحلات جديدة حتى يصدر القرار."))).toBe(true);
    await press(L.publish(t));
    expect(mockApi.calls("POST /rides")).toHaveLength(0);
  });

  forLangs("Y10", "before any acceptance Edit goes through the map steps, opening on the ride's places, then saves the seats", async ({ lang, t }) => {
    withRide(driverRide({ counts: { pending: 2, accepted: 0, onBoard: 0 } }));
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    expect(hasText(t("8.4 km · 12 min", "8.4 km · 12 دقيقة")) || hasText(/8\.4 km/)).toBe(true);
    expect(hasText(t("Pending requests", "طلبات معلّقة"))).toBe(true);
    await press(t("Edit ride", "تعديل الرحلة"));
    // the ride's own start, ready to confirm without asking for its address
    expect(isAt.pickStart(t)).toBe(true);
    expect(hasText(place("Abdali").address)).toBe(true);
    expect(isDisabled(rideSteps.confirmStart(t))).toBe(false);
    await walkEdit(t);
    expect(hasText(/A passenger was accepted|تم قبول راكب/)).toBe(false);
    await typeInto(L.seats(t), "2");
    await press(t("Save changes", "حفظ التغييرات"));
    const sent = mockApi.calls("PATCH /rides/7");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.body).toEqual({ seats: 2 });
    expect(isAt.driverRide(t)).toBe(true);
    expect(hasText(t("The ride was updated. Passengers were told.", "تم تحديث الرحلة وإبلاغ الركاب."))).toBe(true);
  });

  forLangs("Y10b", "nothing changed is not sent; a new departure or a new destination is", async ({ lang, t }) => {
    withRide();
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Edit ride", "تعديل الرحلة"));
    await walkEdit(t);
    await press(t("Save changes", "حفظ التغييرات"));
    expect(hasText(t("Nothing was changed.", "لم يتم تغيير أي شيء."))).toBe(true);
    expect(mockApi.calls("PATCH /rides/7")).toHaveLength(0);
    await pickDateTime(t, L.departure(t), new Date("2026-12-15T08:00:00Z"));
    await press(t("Save changes", "حفظ التغييرات"));
    expect(mockApi.calls("PATCH /rides/7")[0]?.body).toEqual({ departureAt: "2026-12-15T08:00:00.000Z" });
    // a new destination chosen on the map is sent as the only place change
    await press(t("Edit ride", "تعديل الرحلة"));
    await press(rideSteps.confirmStart(t));
    await dragMap(place("Sweileh"));
    await press(rideSteps.confirmEnd(t));
    await press(rideSteps.continue(t));
    await press(t("Save changes", "حفظ التغييرات"));
    expect(mockApi.calls("PATCH /rides/7")[1]?.body).toEqual({ end: { address: rideSteps.street(t), lng: 35.84, lat: 32.02 } });
  });

  forLangs("Y10c", "after an acceptance Edit skips the map steps: only the seats can change, and only upwards", async ({ lang, t }) => {
    withRide(driverRide({ seatsTotal: 2, seatsAvailable: 1, counts: { pending: 0, accepted: 1, onBoard: 0 } }));
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Edit ride", "تعديل الرحلة"));
    expect(isAt.pickStart(t)).toBe(false);
    expect(hasText(/A passenger was accepted, so the route and the time are fixed/) || hasText(/تم قبول راكب، لذلك المسار والوقت ثابتان/)).toBe(true);
    expect(hasText(L.addStop(t))).toBe(false);
    await typeInto(L.seats(t), "1");
    await press(t("Save changes", "حفظ التغييرات"));
    expect(hasText(t("Enter the seats for passengers: 2 to 3.", "أدخل مقاعد الركاب: من 2 إلى 3."))).toBe(true);
    expect(mockApi.calls("PATCH /rides/7")).toHaveLength(0);
    await typeInto(L.seats(t), "3");
    await press(t("Save changes", "حفظ التغييرات"));
    expect(mockApi.calls("PATCH /rides/7")[0]?.body).toEqual({ seats: 3 });
  });

  forLangs("Y10d", "a refused edit is shown in words", async ({ lang, t }) => {
    withRide();
    mockApi.on("PATCH /rides/{id}", 409, apiError("RIDE_LOCKED_AFTER_ACCEPTANCE"));
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Edit ride", "تعديل الرحلة"));
    await walkEdit(t);
    await typeInto(L.seats(t), "2");
    await press(t("Save changes", "حفظ التغييرات"));
    expect(hasText(/only the seats can change|يمكن تغيير المقاعد فقط/)).toBe(true);
  });

  forLangs("Y11", "cancelling shows the cost first, needs a reason and returns to Driver home", async ({ lang, t }) => {
    withRide();
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Cancel ride", "إلغاء الرحلة"));
    expect(mockApi.calls("GET /rides/7/cancellation-preview")).toHaveLength(1);
    expect(hasText(t("Cancel this ride?", "إلغاء هذه الرحلة؟"))).toBe(true);
    expect(hasText(/^Free cancellation|^إلغاء مجاني/)).toBe(true);
    // no reason yet: the button does nothing
    await press(t("Cancel the ride", "إلغاء الرحلة"));
    expect(mockApi.calls("POST /rides/7/cancel")).toHaveLength(0);
    await press(t("Emergency", "حالة طارئة"));
    await press(t("Cancel the ride", "إلغاء الرحلة"));
    expect(mockApi.calls("POST /rides/7/cancel")[0]?.body).toEqual({ reasonCode: "EMERGENCY" });
    expect(isAt.driverHome(t)).toBe(true);
    expect(hasText(t("The ride was cancelled.", "تم إلغاء الرحلة."))).toBe(true);
  });

  forLangs("Y11b", "a late cancellation shows the compensation", async ({ lang, t }) => {
    withRide();
    mockApi.on("GET /rides/{id}/cancellation-preview", 200, { data: { late: true, affectedPassengers: 2, compensationPerPassenger: "1.00", compensationTotal: "2.00" } });
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Cancel ride", "إلغاء الرحلة"));
    expect(hasText(/late cancellation|إلغاء متأخر/)).toBe(true);
    expect(hasText(/1\.00 JOD to each accepted passenger \(2, 2\.00 JOD in total\)|1\.00 دينار لكل راكب مقبول \(2، المجموع 2\.00 دينار\)/)).toBe(true);
    await press(t("Keep the ride", "الإبقاء على الرحلة"));
    expect(isAt.driverRide(t)).toBe(true);
    expect(mockApi.calls("POST /rides/7/cancel")).toHaveLength(0);
  });

  forLangs("Y11c", "a ride that already started cannot be cancelled", async ({ lang, t }) => {
    withRide();
    mockApi.on("GET /rides/{id}/cancellation-preview", 409, apiError("RIDE_ALREADY_STARTED"));
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    await press(t("Cancel ride", "إلغاء الرحلة"));
    expect(hasText(t("The ride has already started.", "بدأت الرحلة بالفعل."))).toBe(true);
    expect(isAt.driverRide(t)).toBe(true);
  });

  forLangs("Y12", "ride:updated reloads the open ride and the list; another ride changes nothing", async ({ lang, t }) => {
    withRide();
    await atDriverHome(lang, t);
    await press(t("Open", "فتح"));
    expect(mockApi.calls("GET /rides/7")).toHaveLength(1);
    await serverEmit("ride:updated", { rideId: 99, status: "full", seatsAvailable: 0 });
    expect(mockApi.calls("GET /rides/7")).toHaveLength(1);
    mockApi.on("GET /rides/{id}", 200, { data: driverRide({ status: "full", seatsAvailable: 0 }) });
    await serverEmit("ride:updated", { rideId: 7, status: "full", seatsAvailable: 0 });
    expect(mockApi.calls("GET /rides/7")).toHaveLength(2);
    expect(hasText(t("Full", "ممتلئة"))).toBe(true);
    expect(hasText(t("Edit ride", "تعديل الرحلة"))).toBe(true);
  });

  forLangs("Y12b", "My ride shows the route of the ride on the map (no role has a Map tab)", async ({ lang, t }) => {
    withRide();
    await atDriverHome(lang, t);
    expect(screen.queryByRole("tab", { name: t("Map", "الخريطة") })).toBeNull();
    await press(t("Open", "فتح"));
    expect(isAt.driverRide(t)).toBe(true);
    expect(hasText(place("Abdali").address)).toBe(true);
    expect(mockMaps.drawn().lines).toContain(2);
    await arrowBack(t);
    expect(isAt.driverHome(t)).toBe(true);
  });
});
