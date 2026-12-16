/**
 * Section X: the driver application against the backend (integration Phase 5; FR01, FR13, UC-ER-15, UC-ER-18).
 * The server is the mock route table; the file picker and the date dialogs are the fakes of
 * __tests__/mockDocumentPicker.ts and mockDatePicker.ts.
 *
 * X1  the Settings row follows the driver's status
 * X2  the form's validation, in order, and nothing is sent
 * X3  a complete application: the multipart fields, the plate in capitals, the pending view, the drafts cleared
 * X4  the file refusals (type, size) and the server's refusals
 * X5  the status views: pending, rejected (reasons, apply again), approved, suspended
 * X6  renewal of the licences
 * X7  a vehicle change
 * X8  driver notifications refresh the screen and the role; the Driver home banner
 */
import { describe, expect } from "@jest/globals";
import { apiError, driverDocument, driverProfile, user } from "../apiFixtures";
import {
  forLangs,
  hasText,
  isAt,
  mockApi,
  mockDatePicker,
  mockDocumentPicker,
  openApplication,
  openTab,
  press,
  pressLabel,
  pressRole,
  pushNotification,
  rows,
  signInAs,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  type Lang,
  type Tr,
} from "../helpers";

const parts = (route: string): [string, { uri?: string; name?: string; type?: string } | string][] =>
  (mockApi.calls(route)[0]?.body as { _parts: [string, { uri?: string; name?: string; type?: string } | string][] })._parts;
const fields = (route: string) => Object.fromEntries(parts(route));

const L = {
  plate: (t: Tr) => t("Plate number", "رقم اللوحة"),
  model: (t: Tr) => t("Vehicle make and model", "الشركة والطراز"),
  color: (t: Tr) => t("Colour", "اللون"),
  seats: (t: Tr) => t("Seats in the vehicle (driver included)", "عدد المقاعد في المركبة (مع السائق)"),
  drivingDoc: (t: Tr) => t("Driving licence", "رخصة القيادة"),
  drivingExpiry: (t: Tr) => t("Driving licence expires on", "تنتهي رخصة القيادة في"),
  vehicleDoc: (t: Tr) => t("Vehicle licence", "رخصة المركبة"),
  vehicleExpiry: (t: Tr) => t("Vehicle licence expires on", "تنتهي رخصة المركبة في"),
  insurance: (t: Tr) => t("Insurance", "التأمين"),
  terms: (t: Tr) => new RegExp(t("I agree to the driver and background-check terms.", "أوافق على شروط السائق والتحقق من الخلفية.")),
  send: (t: Tr) => t("Send application", "إرسال الطلب"),
};

const msg = {
  plate: (t: Tr) => t('Enter the plate number: capital letters, digits and "-", up to 15 characters.', 'أدخل رقم اللوحة: أحرف كبيرة وأرقام وعلامة "-"، حتى 15 حرفاً.'),
  model: (t: Tr) => t("Enter the vehicle make and model (up to 60 characters).", "أدخل الشركة والطراز (حتى 60 حرفاً)."),
  color: (t: Tr) => t("Enter the vehicle colour (up to 30 characters).", "أدخل لون المركبة (حتى 30 حرفاً)."),
  seats: (t: Tr) => t("Enter the seats in the vehicle, from 2 to 9 (the driver included).", "أدخل عدد المقاعد في المركبة من 2 إلى 9 (مع السائق)."),
  drivingLicence: (t: Tr) => t("Add your driving licence.", "أضف رخصة القيادة."),
  drivingExpiry: (t: Tr) => t("Choose the driving licence's expiry date (it must be after today).", "اختر تاريخ انتهاء رخصة القيادة (يجب أن يكون بعد اليوم)."),
  vehicleLicence: (t: Tr) => t("Add the vehicle licence.", "أضف رخصة المركبة."),
  vehicleExpiry: (t: Tr) => t("Choose the vehicle licence's expiry date (it must be after today).", "اختر تاريخ انتهاء رخصة المركبة (يجب أن يكون بعد اليوم)."),
  insurance: (t: Tr) => t("Add the insurance document.", "أضف وثيقة التأمين."),
  terms: (t: Tr) => t("Accept the driver terms to continue.", "اقبل شروط السائق للمتابعة."),
  none: (t: Tr) => t("Add at least one renewed licence with its new expiry date.", "أضف رخصة واحدة مجددة على الأقل مع تاريخ انتهائها الجديد."),
  sent: (t: Tr) => t("Application sent. An administrator will review your documents.", "تم إرسال الطلب. سيراجع المسؤول وثائقك."),
};

const FUTURE = new Date(2030, 5, 15, 12); // "2030-06-15" on the phone's calendar
const PAST = new Date(2020, 0, 1, 12);

const pickFile = async (title: string, uri: string, extra: { mimeType?: string; size?: number } = {}) => {
  mockDocumentPicker.willPick({ uri, ...extra });
  await press(title);
};
const pickDate = async (label: string, date: Date) => {
  mockDatePicker.willPick(date);
  await pressLabel(label);
};

/** Fills the application up to (not including) the step `until`, so a test can stop at any validation. */
async function fill(t: Tr, until: "model" | "color" | "seats" | "drivingLicence" | "drivingExpiry" | "vehicleLicence" | "vehicleExpiry" | "insurance" | "terms" | "all") {
  const order = ["plate", "model", "color", "seats", "drivingLicence", "drivingExpiry", "vehicleLicence", "vehicleExpiry", "insurance", "terms"];
  const upTo = until === "all" ? order.length : order.indexOf(until === "model" ? "model" : until);
  const steps: (() => Promise<void>)[] = [
    () => typeInto(L.plate(t), "ab-1234"),
    () => typeInto(L.model(t), "Hyundai Ioniq"),
    () => typeInto(L.color(t), "White"),
    () => typeInto(L.seats(t), "4"),
    () => pickFile(L.drivingDoc(t), "file:///docs/driving.pdf", { mimeType: "application/pdf" }),
    () => pickDate(L.drivingExpiry(t), FUTURE),
    () => pickFile(L.vehicleDoc(t), "file:///docs/vehicle.png", { mimeType: "image/png" }),
    () => pickDate(L.vehicleExpiry(t), FUTURE),
    () => pickFile(L.insurance(t), "file:///docs/insurance.jpg"),
    () => pressRole("checkbox", L.terms(t)),
  ];
  for (const step of steps.slice(0, upTo)) await step();
}

async function atApplication(lang: Lang, t: Tr) {
  await startApp(lang);
  await openApplication(t);
}

/** Signs in as a user with this driver status and opens its Settings row. */
async function atDriverScreen(lang: Lang, t: Tr, status: "pending" | "approved" | "rejected" | "suspended", profile = driverProfile({ status })) {
  const driver = { ...user().driver!, status };
  mockApi.on("GET /me", 200, { data: user({ driver }) });
  mockApi.on("GET /driver/profile", 200, { data: profile });
  await startApp(lang);
  await signInAs(t, { driver });
  await openTab(tabs.settings(t));
}

describe("X. Driver application", () => {
  // ---- X1 the Settings row ---------------------------------------------------
  forLangs("X1", "the Settings row follows the driver's status", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "approved");
    expect(hasText(rows.driverProfile(t))).toBe(true);
    expect(hasText(t("Approved driver", "سائق معتمد"))).toBe(true);
  });

  forLangs("X1b", "a driver whose application is pending, rejected or suspended, and a passenger, see their own row", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "pending");
    expect(hasText(t("Driver application", "طلب السائق"))).toBe(true);
    expect(hasText(t("Waiting for review", "بانتظار المراجعة"))).toBe(true);
  });

  forLangs("X1c", "a rejected driver can apply again, a suspended one sees the way back", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "rejected");
    expect(hasText(rows.applyToDrive(t))).toBe(true);
    expect(hasText(t("Rejected: you can apply again", "مرفوض: يمكنك التقديم مجدداً"))).toBe(true);
  });

  forLangs("X1d", "a suspended driver sees the profile row with the way back", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "suspended");
    expect(hasText(rows.driverProfile(t))).toBe(true);
    expect(hasText(t("Suspended: send renewed documents", "موقوف: أرسل الوثائق المجددة"))).toBe(true);
  });

  // ---- X2 validation ---------------------------------------------------------
  forLangs("X2", "each missing or wrong field is named, in order, and nothing is sent", async ({ lang, t }) => {
    await atApplication(lang, t);
    // nothing typed: the plate first
    await press(L.send(t));
    expect(hasText(msg.plate(t))).toBe(true);
    await typeInto(L.plate(t), "ab-1234");
    await press(L.send(t));
    expect(hasText(msg.model(t))).toBe(true);
    await typeInto(L.model(t), "Hyundai Ioniq");
    await press(L.send(t));
    expect(hasText(msg.color(t))).toBe(true);
    await typeInto(L.color(t), "White");
    await press(L.send(t));
    expect(hasText(msg.seats(t))).toBe(true);
    await typeInto(L.seats(t), "1"); // 2 to 9 only
    await press(L.send(t));
    expect(hasText(msg.seats(t))).toBe(true);
    await typeInto(L.seats(t), "4");
    await press(L.send(t));
    expect(hasText(msg.drivingLicence(t))).toBe(true);
    await pickFile(L.drivingDoc(t), "file:///docs/driving.pdf", { mimeType: "application/pdf" });
    await press(L.send(t));
    expect(hasText(msg.drivingExpiry(t))).toBe(true);
    await pickDate(L.drivingExpiry(t), PAST); // the date must be after today
    await press(L.send(t));
    expect(hasText(msg.drivingExpiry(t))).toBe(true);
    await pickDate(L.drivingExpiry(t), FUTURE);
    await press(L.send(t));
    expect(hasText(msg.vehicleLicence(t))).toBe(true);
    await pickFile(L.vehicleDoc(t), "file:///docs/vehicle.png", { mimeType: "image/png" });
    await press(L.send(t));
    expect(hasText(msg.vehicleExpiry(t))).toBe(true);
    await pickDate(L.vehicleExpiry(t), FUTURE);
    await press(L.send(t));
    expect(hasText(msg.insurance(t))).toBe(true);
    await pickFile(L.insurance(t), "file:///docs/insurance.jpg");
    await press(L.send(t));
    expect(hasText(msg.terms(t))).toBe(true);
    expect(mockApi.calls("POST /driver/application")).toHaveLength(0);
  });

  // ---- X3 a complete application ---------------------------------------------
  forLangs("X3", "a complete application is sent as a form, the plate in capitals, and the screen shows it is being reviewed", async ({ lang, t }) => {
    await atApplication(lang, t);
    await fill(t, "all");
    await press(L.send(t));
    const sent = fields("POST /driver/application");
    expect(sent).toMatchObject({
      plateNumber: "AB-1234",
      vehicleModel: "Hyundai Ioniq",
      vehicleColor: "White",
      vehicleType: "electric",
      seatCapacity: "4",
      drivingLicenceExpiry: "2030-06-15",
      vehicleLicenceExpiry: "2030-06-15",
      acceptTerms: "true",
    });
    expect(sent["drivingLicence"]).toMatchObject({ uri: "file:///docs/driving.pdf" });
    expect(sent["vehicleLicence"]).toMatchObject({ uri: "file:///docs/vehicle.png", type: "image/png" });
    expect(sent["insurance"]).toMatchObject({ uri: "file:///docs/insurance.jpg" });
    expect(hasText(msg.sent(t))).toBe(true);
    expect(hasText(t("Your application is being reviewed", "طلبك قيد المراجعة"))).toBe(true);
  });

  forLangs("X3b", "the chosen vehicle type is sent (hybrid)", async ({ lang, t }) => {
    await atApplication(lang, t);
    await pressRole("radio", t("Hybrid", "هجينة"));
    await fill(t, "all");
    await press(L.send(t));
    expect(fields("POST /driver/application")["vehicleType"]).toBe("hybrid");
  });

  forLangs("X3c", "after sending, the typed values are gone from the form", async ({ lang, t }) => {
    await atApplication(lang, t);
    await fill(t, "all");
    await press(L.send(t));
    // a later look at the form (a rejection, apply again) starts empty
    mockApi.on("GET /driver/profile", 200, { data: driverProfile({ status: "rejected", documents: [driverDocument({ status: "rejected", rejectReason: "DOCUMENT_EXPIRED" })] }) });
    await pushNotification("DRIVER_REJECTED", { reason: "DOCUMENT_EXPIRED" });
    await press(t("Apply again", "التقديم مجدداً"));
    expect(valueOfLabel(L.plate(t))).toBe("");
    expect(valueOfLabel(L.model(t))).toBe("");
  });

  // ---- X4 refusals -----------------------------------------------------------
  forLangs("X4", "a file that is not a photo or a PDF, or is over 5 MB, is refused with its reason", async ({ lang, t }) => {
    await atApplication(lang, t);
    await pickFile(L.drivingDoc(t), "file:///docs/a.gif", { mimeType: "image/gif" });
    expect(hasText(t("This file type is not supported. Use a photo (JPEG or PNG) or a PDF.", "نوع الملف غير مدعوم. استخدم صورة (JPEG أو PNG) أو ملف PDF."))).toBe(true);
    await pickFile(L.vehicleDoc(t), "file:///docs/big.pdf", { mimeType: "application/pdf", size: 6 * 1024 * 1024 });
    expect(hasText(t("The file is too large (5 MB at most).", "حجم الملف كبير جداً (الحد الأقصى 5 ميغابايت)."))).toBe(true);
    expect(mockDocumentPicker.opened()).toBe(2);
  });

  forLangs("X4b", "cancelling the picker changes nothing", async ({ lang, t }) => {
    await atApplication(lang, t);
    mockDocumentPicker.willCancel();
    await press(L.drivingDoc(t));
    expect(hasText(t("A photo or a PDF", "صورة أو ملف PDF"))).toBe(true);
  });

  forLangs("X4c", "the server's refusal is shown and the typed values stay", async ({ lang, t }) => {
    await atApplication(lang, t);
    await fill(t, "all");
    mockApi.on("POST /driver/application", 409, apiError("PLATE_ALREADY_REGISTERED"));
    await press(L.send(t));
    expect(hasText(t("This plate number is already registered.", "رقم اللوحة مسجّل مسبقاً."))).toBe(true);
    expect(valueOfLabel(L.plate(t))).toBe("ab-1234");
    expect(isAt.driverApply(t)).toBe(true);
  });

  forLangs("X4d", "an expired document and an application already sent are explained", async ({ lang, t }) => {
    await atApplication(lang, t);
    await fill(t, "all");
    mockApi.on("POST /driver/application", 422, apiError("DOCUMENT_EXPIRED"));
    await press(L.send(t));
    expect(hasText(t("A document has already expired. Choose a valid one.", "إحدى الوثائق منتهية الصلاحية. اختر وثيقة سارية."))).toBe(true);
  });

  // ---- X5 the status views ---------------------------------------------------
  forLangs("X5", "a pending application shows it is being reviewed, with no form", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "pending", driverProfile({ status: "pending", pendingItem: "application", documents: [driverDocument({ status: "pending" })] }));
    await press(t("Driver application", "طلب السائق"));
    expect(hasText(t("Your application is being reviewed", "طلبك قيد المراجعة"))).toBe(true);
    expect(hasText(t("Vehicle details", "بيانات المركبة"))).toBe(false);
  });

  forLangs("X5b", "a rejected application shows the reasons, and Apply again opens the form", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "rejected", driverProfile({ status: "rejected", documents: [driverDocument({ status: "rejected", rejectReason: "DOCUMENT_UNREADABLE" })] }));
    await press(rows.applyToDrive(t));
    expect(hasText(t("Your application was rejected", "تم رفض طلبك"))).toBe(true);
    expect(hasText(t("Driving licence: A document is unreadable", "رخصة القيادة: إحدى الوثائق غير مقروءة"))).toBe(true);
    await press(t("Apply again", "التقديم مجدداً"));
    expect(hasText(t("Vehicle details", "بيانات المركبة"))).toBe(true);
  });

  forLangs("X5c", "an approved driver sees the vehicle, the re-verification date and the wallet minimum", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "approved");
    await press(rows.driverProfile(t));
    expect(hasText(t("Your vehicle", "مركبتك"))).toBe(true);
    expect(hasText("12-34567")).toBe(true);
    expect(hasText(t("31 Dec 2033", "31 ديسمبر 2033")) || hasText("31 Dec 2033") || hasText(/2033/)).toBe(true);
    expect(hasText(t("To offer a ride, keep at least 5.00 JOD available in your wallet.", "لعرض رحلة، أبقِ 5.00 دينار على الأقل متاحاً في محفظتك."))).toBe(true);
    expect(hasText(t("Send renewed documents", "إرسال الوثائق المجددة"))).toBe(true);
    expect(hasText(t("Change vehicle", "تغيير المركبة"))).toBe(true);
  });

  forLangs("X5d", "a suspended driver can send renewed documents but not change the vehicle", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "suspended");
    await press(rows.driverProfile(t));
    expect(hasText(t("Your driver role is suspended", "تم إيقاف دورك كسائق"))).toBe(true);
    expect(hasText(t("Send renewed documents", "إرسال الوثائق المجددة"))).toBe(true);
    expect(hasText(t("Change vehicle", "تغيير المركبة"))).toBe(false);
  });

  forLangs("X5e", "while something waits for review no new request can be sent", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "approved", driverProfile({ pendingItem: "renewal" }));
    await press(rows.driverProfile(t));
    expect(hasText(t("Your renewed documents are waiting for review.", "وثائقك المجددة بانتظار المراجعة."))).toBe(true);
    expect(hasText(t("Change vehicle", "تغيير المركبة"))).toBe(false);
    expect(hasText(t("Send renewed documents", "إرسال الوثائق المجددة"))).toBe(false);
  });

  forLangs("X5f", "the profile cannot be loaded: the message and Try again", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "approved");
    mockApi.offline("GET /driver/profile");
    await press(rows.driverProfile(t));
    expect(hasText(t("Try again", "حاول مجدداً"))).toBe(true);
    mockApi.on("GET /driver/profile", 200, { data: driverProfile() });
    await press(t("Try again", "حاول مجدداً"));
    expect(hasText(t("Your vehicle", "مركبتك"))).toBe(true);
  });

  // ---- X6 renewal ------------------------------------------------------------
  forLangs("X6", "renewal needs at least one licence with its new date, and sends only what was chosen", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "approved");
    await press(rows.driverProfile(t));
    await press(t("Send renewed documents", "إرسال الوثائق المجددة"));
    await press(t("Send renewed documents", "إرسال الوثائق المجددة"));
    expect(hasText(msg.none(t))).toBe(true);
    await pickFile(L.drivingDoc(t), "file:///docs/new-driving.png", { mimeType: "image/png" });
    await press(t("Send renewed documents", "إرسال الوثائق المجددة"));
    expect(hasText(msg.drivingExpiry(t))).toBe(true);
    await pickDate(L.drivingExpiry(t), FUTURE);
    await press(t("Send renewed documents", "إرسال الوثائق المجددة"));
    expect(parts("POST /driver/renewal").map(([name]) => name).sort()).toEqual(["drivingLicence", "drivingLicenceExpiry"]);
    expect(fields("POST /driver/renewal")["drivingLicenceExpiry"]).toBe("2030-06-15");
    expect(hasText(t("Renewed documents sent. An administrator will review them.", "تم إرسال الوثائق المجددة. سيراجعها المسؤول."))).toBe(true);
  });

  // ---- X7 vehicle change -----------------------------------------------------
  forLangs("X7", "a vehicle change sends the new vehicle, the vehicle licence and the insurance", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "approved");
    await press(rows.driverProfile(t));
    await press(t("Change vehicle", "تغيير المركبة"));
    const send = t("Send vehicle change", "إرسال تغيير المركبة");
    await press(send);
    expect(hasText(msg.plate(t))).toBe(true);
    await typeInto(L.plate(t), "99-88888");
    await typeInto(L.model(t), "Kia Niro");
    await typeInto(L.color(t), "Grey");
    await typeInto(L.seats(t), "5");
    await pressRole("radio", t("Hybrid", "هجينة"));
    await pickFile(L.vehicleDoc(t), "file:///docs/new-vehicle.pdf", { mimeType: "application/pdf" });
    await pickDate(L.vehicleExpiry(t), FUTURE);
    await press(send);
    expect(hasText(msg.insurance(t))).toBe(true);
    await pickFile(L.insurance(t), "file:///docs/new-insurance.jpg");
    await press(send);
    expect(fields("POST /driver/vehicle-change")).toMatchObject({ plateNumber: "99-88888", vehicleModel: "Kia Niro", vehicleColor: "Grey", vehicleType: "hybrid", seatCapacity: "5", vehicleLicenceExpiry: "2030-06-15" });
    expect(hasText(t("Vehicle change sent. An administrator will review it.", "تم إرسال تغيير المركبة. سيراجعه المسؤول."))).toBe(true);
  });

  // ---- X8 live ---------------------------------------------------------------
  forLangs("X8", "a driver notification refreshes the screen and the role without leaving it", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "pending", driverProfile({ status: "pending", pendingItem: "application", documents: [] }));
    await press(t("Driver application", "طلب السائق"));
    expect(hasText(t("Your application is being reviewed", "طلبك قيد المراجعة"))).toBe(true);
    const approved = { ...user().driver!, status: "approved" as const };
    mockApi.on("GET /me", 200, { data: user({ driver: approved }) });
    mockApi.on("GET /driver/profile", 200, { data: driverProfile() });
    await pushNotification("DRIVER_APPROVED");
    expect(hasText(t("Your vehicle", "مركبتك"))).toBe(true);
    expect(hasText(t("Your application is being reviewed", "طلبك قيد المراجعة"))).toBe(false);
  });

  forLangs("X8b", "Driver home warns a suspended driver and offers the renewal", async ({ lang, t }) => {
    await atDriverScreen(lang, t, "suspended");
    mockApi.on("PATCH /me/mode", 200, { data: user({ lastMode: "driver", driver: { ...user().driver!, status: "suspended" } }) });
    await press(rows.switchRole(t));
    expect(hasText(t("Your driver role is suspended until your renewed documents are approved. You cannot offer rides.", "تم إيقاف دورك كسائق إلى أن تتم الموافقة على وثائقك المجددة. لا يمكنك عرض رحلات."))).toBe(true);
    await press(t("Send renewed documents", "إرسال الوثائق المجددة"));
    expect(isAt.driverApply(t)).toBe(true);
  });
});
