/**
 * Section W: the wallet against the backend (integration Phase 4). The server is the mock route table; the date and
 * the photo library are the fakes of __tests__/mockDatePicker.ts and mockImagePicker.ts.
 *
 * W1  the balances: available, balance, on hold, withdrawable; a negative balance; the cards on both homes
 * W2  a top-up: sent as a form with the file, then waiting for review
 * W3  top-up validation and the amount boundaries (1.00 to 500.00)
 * W4  the server's refusals and the proof refusals
 * W5  withdrawal: form, validation, the held amount, the driver warning, the refusals
 * W6  the ledger: titles, signs, status, rejection reason, paging
 * W7  money notifications reload the balance and the ledger
 */
import { describe, expect, it } from "@jest/globals";
import { screen } from "@testing-library/react-native";
import { apiError, transaction, wallet } from "../apiFixtures";
import {
  fillTopUp,
  forLangs,
  hasText,
  isAt,
  login,
  makeTr,
  mockApi,
  mockDatePicker,
  pickDateTime,
  mockImagePicker,
  openTab,
  press,
  pressLabel,
  pushNotification,
  signInAs,
  startApp,
  tabs,
  typeInto,
  valueOfLabel,
  type Lang,
  type Tr,
} from "../helpers";

const amountLabel = (t: Tr) => t("Amount (JOD)", "المبلغ (دينار)");
const withdrawAmountLabel = (t: Tr) => t("Amount to withdraw (JOD)", "المبلغ المراد سحبه (دينار)");
const send = (t: Tr) => t("Send top-up request", "إرسال طلب الشحن");
const money = (t: Tr, amount: string) => t(`${amount} JOD`, `${amount} دينار`);

async function atWallet(lang: Lang, t: Tr) {
  await startApp(lang);
  await login(t);
  await press(t("Charge account", "شحن المحفظة"));
  expect(isAt.wallet(t)).toBe(true);
}

const topupBody = () => Object.fromEntries((mockApi.calls("POST /wallet/topups")[0]?.body as { _parts: [string, unknown][] })._parts);

async function openWithdrawal(t: Tr) {
  await press(t("Request withdrawal", "طلب سحب"));
}

async function fillWithdrawal(t: Tr, amount = "4") {
  await typeInto(withdrawAmountLabel(t), amount);
  await typeInto(t("Full legal name (four names)", "الاسم القانوني الكامل (أربعة أسماء)"), "Omar Khaled Ahmad Nasser");
  await typeInto(t("Your CliQ alias", "اسم كليك المستعار"), "omar.n");
}

describe("W. Wallet", () => {
  // ---- W1 balances -------------------------------------------------------------
  forLangs("W1a", "the card shows what the server says: available, balance, on hold, withdrawable", async ({ lang, t }) => {
    mockApi.on("GET /wallet", 200, { data: wallet({ balance: "20.15", held: "6.00", available: "14.15", withdrawable: "13.15" }) });
    await atWallet(lang, t);
    expect(hasText(money(t, "14.15"))).toBe(true);
    expect(hasText(money(t, "20.15"))).toBe(true);
    expect(hasText(money(t, "6.00"))).toBe(true);
    expect(hasText(money(t, "13.15"))).toBe(true);
    expect(hasText(t("On hold", "محجوز"))).toBe(true);
  });

  forLangs("W1b", "a negative balance says how to settle it", async ({ lang, t }) => {
    mockApi.on("GET /wallet", 200, { data: wallet({ balance: "-2.50", available: "-2.50", withdrawable: "0.00" }) });
    await atWallet(lang, t);
    expect(hasText(t("Your balance is negative. Top up to settle it; the money goes to the drivers you owe first.", "رصيدك سالب. اشحن محفظتك لتسويته؛ يذهب المبلغ أولاً إلى السائقين المستحقين."))).toBe(true);
  });

  forLangs("W1c", "when the wallet cannot be loaded the card shows a dash and the reason, not sample numbers", async ({ lang, t }) => {
    mockApi.offline("GET /wallet");
    await atWallet(lang, t);
    expect(hasText("—")).toBe(true);
    expect(hasText(t("Cannot reach the EcoRide server. Check your connection and try again.", "تعذّر الوصول إلى خادم EcoRide. تحقق من اتصالك وحاول مجدداً."))).toBe(true);
    expect(hasText("12.50 JOD")).toBe(false);
  });

  forLangs("W1d", "both home screens show the available balance from the server", async ({ lang, t }) => {
    mockApi.on("GET /wallet", 200, { data: wallet({ available: "3.25", balance: "3.25" }) });
    await startApp(lang);
    await login(t);
    expect(hasText(money(t, "3.25"))).toBe(true);
    await openTab(tabs.settings(t));
    await press(t("Switch role", "تبديل الدور"));
    expect(isAt.driverHome(t)).toBe(true);
    expect(hasText(money(t, "3.25"))).toBe(true);
  });

  // ---- W2 top-up ---------------------------------------------------------------
  forLangs("W2a", "a complete top-up is sent as a form with the file, then waits for review", async ({ lang, t }) => {
    await atWallet(lang, t);
    await fillTopUp(t, { amount: "10.5", reference: "CQ-777" });
    await press(send(t));
    const body = topupBody();
    expect(body.amount).toBe("10.50");
    expect(body.cliqReference).toBe("CQ-777");
    expect(body.transferAt).toBe("2026-12-12T06:00:00.000Z");
    expect(body.proof).toMatchObject({ uri: "file:///proofs/transfer.png", type: "image/png" });
    expect(hasText(t("Top-up request sent. It is waiting for review.", "تم إرسال طلب الشحن وهو بانتظار المراجعة."))).toBe(true);
    // the request is in the activity list as pending, and the form is empty again
    expect(hasText(t("Waiting for review", "بانتظار المراجعة"))).toBe(true);
    expect(hasText(/CQ-777/)).toBe(true);
    expect(valueOfLabel(amountLabel(t))).toBe("");
    expect(valueOfLabel(t("CliQ reference number", "رقم مرجع كليك"))).toBe("");
    expect(hasText(t("Add transfer evidence", "إضافة إثبات التحويل"))).toBe(true);
  });

  forLangs("W2b", "the top-up form is kept when leaving the wallet and coming back", async ({ lang, t }) => {
    await atWallet(lang, t);
    await fillTopUp(t, { amount: "25", reference: "KEEP-1" });
    await pressLabel(t("Back", "رجوع"));
    await press(t("Charge account", "شحن المحفظة"));
    expect(valueOfLabel(amountLabel(t))).toBe("25");
    expect(valueOfLabel(t("CliQ reference number", "رقم مرجع كليك"))).toBe("KEEP-1");
    expect(hasText(t("Transfer screenshot added", "تمت إضافة لقطة التحويل"))).toBe(true);
  });

  // ---- W3 validation -----------------------------------------------------------
  const messages = {
    amount: (t: Tr) => t("Enter an amount from 1.00 to 500.00 JOD, with at most 2 decimals.", "أدخل مبلغاً من 1.00 إلى 500.00 دينار، بحد أقصى خانتين عشريتين."),
    reference: (t: Tr) => t("Enter the CliQ reference: letters, digits and \"-\", up to 50 characters.", "أدخل مرجع كليك: أحرف وأرقام وعلامة \"-\"، حتى 50 حرفاً."),
    time: (t: Tr) => t("Choose when you sent the transfer (not in the future).", "اختر وقت إرسال التحويل (ليس في المستقبل)."),
    proof: (t: Tr) => t("Add a screenshot of the transfer.", "أضف لقطة شاشة للتحويل."),
  };

  forLangs("W3a", "each missing part is named, in order, and nothing is sent", async ({ lang, t }) => {
    await atWallet(lang, t);
    await press(send(t));
    expect(hasText(messages.amount(t))).toBe(true);
    await typeInto(amountLabel(t), "10");
    await press(send(t));
    expect(hasText(messages.reference(t))).toBe(true);
    await typeInto(t("CliQ reference number", "رقم مرجع كليك"), "CQ-1");
    await press(send(t));
    expect(hasText(messages.time(t))).toBe(true);
    await pickDateTime(t, t("When you sent the transfer", "وقت إرسال التحويل"), new Date("2026-12-12T06:00:00Z"));
    await press(send(t));
    expect(hasText(messages.proof(t))).toBe(true);
    expect(mockApi.calls("POST /wallet/topups")).toHaveLength(0);
  });

  const badAmounts = ["abc", "0", "0.99", "500.01", "501", "1e3", "1.2.3", ".", "10.123", "-5", "12345"];
  for (const bad of badAmounts) {
    forLangs(`W3b-${bad}`, `the amount '${bad}' is refused`, async ({ lang, t }) => {
      await atWallet(lang, t);
      await fillTopUp(t, { amount: bad });
      await press(send(t));
      expect(hasText(messages.amount(t))).toBe(true);
      expect(mockApi.calls("POST /wallet/topups")).toHaveLength(0);
    });
  }

  const goodAmounts: [typed: string, sent: string][] = [
    ["1", "1.00"],
    ["1.5", "1.50"],
    ["10.50", "10.50"],
    ["500", "500.00"],
    ["  12  ", "12.00"],
  ];
  for (const [typed, sent] of goodAmounts) {
    forLangs(`W3c-${sent}`, `the amount '${typed}' is sent as ${sent}`, async ({ lang, t }) => {
      await atWallet(lang, t);
      await fillTopUp(t, { amount: typed });
      await press(send(t));
      expect(topupBody().amount).toBe(sent);
    });
  }

  forLangs("W3d", "a reference with a space or a symbol is refused; letters, digits and dashes pass", async ({ lang, t }) => {
    await atWallet(lang, t);
    await fillTopUp(t, { reference: "CQ 123" });
    await press(send(t));
    expect(hasText(messages.reference(t))).toBe(true);
    await typeInto(t("CliQ reference number", "رقم مرجع كليك"), "cq-123-ABC");
    await press(send(t));
    expect(topupBody().cliqReference).toBe("cq-123-ABC");
  });

  forLangs("W3e", "a transfer time in the future cannot be chosen", async ({ lang, t }) => {
    await atWallet(lang, t);
    await typeInto(amountLabel(t), "10");
    await typeInto(t("CliQ reference number", "رقم مرجع كليك"), "CQ-1");
    // 09:00 UTC (12 PM in Jordan) is after the fixed "now" of 07:00 (10 AM): the later hours are greyed out and do nothing
    await pickDateTime(t, t("When you sent the transfer", "وقت إرسال التحويل"), new Date("2026-12-12T09:00:00Z"), { confirm: false });
    expect(screen.getByRole("radio", { name: t("PM", "مساءً") })).toBeDisabled(); // no afternoon time is in the past yet
    expect(screen.getByRole("radio", { name: t("Hour 11", "الساعة 11") })).toBeDisabled(); // 11 AM is after 10 AM
    expect(hasText(t("12:00 PM", "12:00 مساءً"))).toBe(false);
    await press(t("Cancel", "إلغاء"));
    mockImagePicker.willPick({ uri: "file:///p.png", mimeType: "image/png", fileSize: 10 });
    await press(t("Add transfer evidence", "إضافة إثبات التحويل"));
    await press(send(t));
    expect(hasText(messages.time(t))).toBe(true);
    expect(mockApi.calls("POST /wallet/topups")).toHaveLength(0);
  });

  forLangs("W3f", "the date and time sheet opens; Cancel keeps the field empty; the chosen time shows AM or PM", async ({ lang, t }) => {
    await atWallet(lang, t);
    await pressLabel(t("When you sent the transfer", "وقت إرسال التحويل"));
    expect(hasText(t("Confirm", "تأكيد"))).toBe(true);
    expect(mockDatePicker.opened()).toEqual([]);
    await press(t("Cancel", "إلغاء"));
    expect(hasText(t("Confirm", "تأكيد"))).toBe(false);
    expect(hasText(t("Choose date and time", "اختر التاريخ والوقت"))).toBe(true);
    // 06:00 UTC is 9:00 in the morning in Jordan
    await pickDateTime(t, t("When you sent the transfer", "وقت إرسال التحويل"), new Date("2026-12-12T06:00:00Z"));
    expect(hasText(new RegExp(t("9:00 AM", "9:00 صباحاً")))).toBe(true);
  });

  // ---- W4 refusals ---------------------------------------------------------------
  forLangs("W4a", "a reference already used is explained and the form is kept", async ({ lang, t }) => {
    await atWallet(lang, t);
    mockApi.on("POST /wallet/topups", 409, apiError("CLIQ_REFERENCE_USED"));
    await fillTopUp(t, { reference: "CQ-USED" });
    await press(send(t));
    expect(hasText(t("This CliQ reference was already used for another top-up.", "مرجع كليك هذا مستخدم في طلب شحن آخر."))).toBe(true);
    expect(valueOfLabel(t("CliQ reference number", "رقم مرجع كليك"))).toBe("CQ-USED");
  });

  forLangs("W4b", "the server's other refusals are shown: file too large, wrong file type, time in the future", async ({ lang, t }) => {
    await atWallet(lang, t);
    await fillTopUp(t);
    mockApi.on("POST /wallet/topups", 413, apiError("FILE_TOO_LARGE"));
    await press(send(t));
    expect(hasText(t("The file is too large (5 MB at most).", "حجم الملف كبير جداً (الحد الأقصى 5 ميغابايت)."))).toBe(true);
    mockApi.on("POST /wallet/topups", 415, apiError("UNSUPPORTED_FILE_TYPE"));
    await press(send(t));
    expect(hasText(t("This file type is not supported. Use a JPEG or PNG image.", "نوع الملف غير مدعوم. استخدم صورة JPEG أو PNG."))).toBe(true);
    mockApi.on("POST /wallet/topups", 422, apiError("TRANSFER_TIME_IN_FUTURE"));
    await press(send(t));
    expect(hasText(t("The transfer time cannot be in the future.", "لا يمكن أن يكون وقت التحويل في المستقبل."))).toBe(true);
  });

  forLangs("W4c", "a GIF or a file over 5 MB is refused on the phone and no proof is kept", async ({ lang, t }) => {
    await atWallet(lang, t);
    mockImagePicker.willPick({ uri: "file:///a.gif", mimeType: "image/gif", fileSize: 10 });
    await press(t("Add transfer evidence", "إضافة إثبات التحويل"));
    expect(hasText(t("This file type is not supported. Use a JPEG or PNG image.", "نوع الملف غير مدعوم. استخدم صورة JPEG أو PNG."))).toBe(true);
    mockImagePicker.willPick({ uri: "file:///big.png", mimeType: "image/png", fileSize: 6 * 1024 * 1024 });
    await press(t("Add transfer evidence", "إضافة إثبات التحويل"));
    expect(hasText(t("The file is too large (5 MB at most).", "حجم الملف كبير جداً (الحد الأقصى 5 ميغابايت)."))).toBe(true);
    expect(hasText(t("Transfer screenshot added", "تمت إضافة لقطة التحويل"))).toBe(false);
  });

  // ---- W5 withdrawal -------------------------------------------------------------
  forLangs("W5a", "the withdrawal form sends the amount, the full name and the alias; the amount is held", async ({ lang, t }) => {
    await atWallet(lang, t);
    await openWithdrawal(t);
    await fillWithdrawal(t, "4");
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(mockApi.calls("POST /wallet/withdrawals")[0]?.body).toEqual({ amount: "4.00", payoutName: "Omar Khaled Ahmad Nasser", payoutAlias: "omar.n" });
    expect(hasText(t("Withdrawal request sent. The amount is held until Finance sends it.", "تم إرسال طلب السحب. المبلغ محجوز إلى أن ترسله الإدارة المالية."))).toBe(true);
    expect(hasText(t("Send withdrawal request", "إرسال طلب السحب"))).toBe(false); // the form closed
    expect(hasText(t("−4.00 JOD", "−4.00 دينار"))).toBe(true); // the ledger shows it
  });

  forLangs("W5b", "an amount, a name with fewer than four parts and an empty alias are refused before sending", async ({ lang, t }) => {
    await atWallet(lang, t);
    await openWithdrawal(t);
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(t("Enter the amount to withdraw, with at most 2 decimals.", "أدخل المبلغ المراد سحبه، بحد أقصى خانتين عشريتين."))).toBe(true);
    await typeInto(withdrawAmountLabel(t), "4");
    await typeInto(t("Full legal name (four names)", "الاسم القانوني الكامل (أربعة أسماء)"), "Omar Nasser");
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(t("Enter your full legal name (four names).", "أدخل اسمك القانوني الكامل (أربعة أسماء)."))).toBe(true);
    await typeInto(t("Full legal name (four names)", "الاسم القانوني الكامل (أربعة أسماء)"), "Omar Khaled Ahmad Nasser");
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(t("Enter your CliQ alias.", "أدخل اسم كليك المستعار."))).toBe(true);
    expect(mockApi.calls("POST /wallet/withdrawals")).toHaveLength(0);
  });

  forLangs("W5c", "the 1.00 JOD rule is explained, and the whole balance may be withdrawn (F52)", async ({ lang, t }) => {
    await atWallet(lang, t);
    await openWithdrawal(t);
    expect(hasText(/At least 1\.00 JOD must stay|يجب أن يبقى 1\.00 دينار/)).toBe(true);
    mockApi.on("POST /wallet/withdrawals", 422, apiError("MIN_BALANCE_MUST_REMAIN"));
    await fillWithdrawal(t, "12");
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(t("At least 1.00 JOD must stay in your wallet. To empty it, withdraw your whole available balance.", "يجب أن يبقى 1.00 دينار على الأقل في محفظتك. لتفريغها اسحب كامل رصيدك المتاح."))).toBe(true);
    mockApi.on("POST /wallet/withdrawals", 422, apiError("AMOUNT_EXCEEDS_WITHDRAWABLE", { withdrawable: "11.50" }));
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(t("The amount is more than you can withdraw.", "المبلغ أكبر مما يمكنك سحبه."))).toBe(true);
    mockApi.on("POST /wallet/withdrawals", 422, apiError("NEGATIVE_BALANCE"));
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(t("Your wallet balance is negative. Top up to settle it first.", "رصيد محفظتك سالب. اشحن المحفظة لتسويته أولاً."))).toBe(true);
    expect(hasText(t("Send withdrawal request", "إرسال طلب السحب"))).toBe(true); // the form stays open with its values
  });

  forLangs("W5d", "a driver left under the minimum is warned with the amount of the minimum", async ({ lang, t }) => {
    await atWallet(lang, t);
    mockApi.on("POST /wallet/withdrawals", 201, { data: { ...transaction({ id: 9, type: "withdrawal", amount: "-8.00", status: "pending", cliqReference: null }), warning: "BELOW_DRIVER_MINIMUM" } });
    await openWithdrawal(t);
    await fillWithdrawal(t, "8");
    await press(t("Send withdrawal request", "إرسال طلب السحب"));
    expect(hasText(/driver minimum of 5\.00 JOD: top up before you offer a ride|الحد الأدنى للسائق \(5\.00 دينار\): اشحن محفظتك قبل عرض رحلة/)).toBe(true);
  });

  // ---- W6 ledger -----------------------------------------------------------------
  forLangs("W6a", "each type has a title and a sign; pending and rejected rows say so, with the reason as text", async ({ lang, t }) => {
    mockApi.on("GET /wallet/transactions", 200, {
      data: [
        transaction({ id: 1, type: "topup", amount: "20.00", status: "pending", cliqReference: "CQ-1" }),
        transaction({ id: 2, type: "topup", amount: "5.00", status: "rejected", cliqReference: "CQ-2", note: "AMOUNT_MISMATCH: The transfer was 4.00 JOD" }),
        transaction({ id: 3, type: "withdrawal", amount: "-4.00", status: "completed", cliqReference: null }),
        transaction({ id: 4, type: "fare", amount: "-8.50", cliqReference: null }),
        transaction({ id: 5, type: "fare", amount: "6.00", cliqReference: null }),
        transaction({ id: 6, type: "deposit_forfeit", amount: "1.00", cliqReference: null }),
        transaction({ id: 7, type: "compensation", amount: "-1.00", cliqReference: null }),
        transaction({ id: 8, type: "commission", amount: "-0.10", cliqReference: null }),
        transaction({ id: 9, type: "debt_recovery", amount: "3.00", cliqReference: null }),
        transaction({ id: 10, type: "reversal", amount: "2.00", cliqReference: null }),
      ],
      meta: { page: 1, pageSize: 20, hasMore: false },
    });
    await atWallet(lang, t);
    for (const title of [
      t("Wallet top-up", "شحن المحفظة"), t("Withdrawal", "سحب"), t("Ride fare", "أجرة رحلة"), t("Fare received", "أجرة مستلمة"),
      t("Deposit received", "عربون مستلم"), t("Compensation paid", "تعويض مدفوع"), t("Commission", "عمولة"),
      t("Unpaid fare recovered", "استرداد أجرة غير مدفوعة"), t("Correction by EcoRide", "تصحيح من EcoRide"),
    ]) expect(hasText(title)).toBe(true);
    expect(hasText(t("+20.00 JOD", "+20.00 دينار"))).toBe(true);
    expect(hasText(t("−4.00 JOD", "−4.00 دينار"))).toBe(true);
    expect(hasText(t("−0.10 JOD", "−0.10 دينار"))).toBe(true);
    expect(hasText(t("Waiting for review", "بانتظار المراجعة"))).toBe(true);
    expect(hasText(t("Rejected", "مرفوض"))).toBe(true);
    expect(hasText(t("The amount does not match: The transfer was 4.00 JOD", "المبلغ غير مطابق: The transfer was 4.00 JOD"))).toBe(true);
  });

  forLangs("W6b", "an empty ledger says so; a long one loads more on request", async ({ lang, t }) => {
    mockApi.on("GET /wallet/transactions", 200, { data: [], meta: { page: 1, pageSize: 20, hasMore: false } });
    await atWallet(lang, t);
    expect(hasText(t("No activity yet.", "لا يوجد نشاط بعد."))).toBe(true);
  });

  forLangs("W6c", "Load more fetches the next page and adds its rows", async ({ lang, t }) => {
    mockApi.on("GET /wallet/transactions", (req) =>
      req.query.page === "2"
        ? { status: 200, body: { data: [transaction({ id: 21, type: "commission", amount: "-0.10", cliqReference: null })], meta: { page: 2, pageSize: 20, hasMore: false } } }
        : { status: 200, body: { data: [transaction({ id: 1 })], meta: { page: 1, pageSize: 20, hasMore: true } } },
    );
    await atWallet(lang, t);
    expect(hasText(t("Commission", "عمولة"))).toBe(false);
    await press(t("Load more", "تحميل المزيد"));
    expect(hasText(t("Commission", "عمولة"))).toBe(true);
    expect(hasText(t("Load more", "تحميل المزيد"))).toBe(false);
    expect(mockApi.calls("GET /wallet/transactions").map((call) => call.query.page)).toEqual(["1", "2"]);
  });

  // ---- W7 live -------------------------------------------------------------------
  forLangs("W7a", "an approved top-up reloads the balance and the ledger while the wallet is open", async ({ lang, t }) => {
    await atWallet(lang, t);
    expect(hasText(money(t, "12.50"))).toBe(true);
    mockApi.on("GET /wallet", 200, { data: wallet({ balance: "32.50", available: "32.50", withdrawable: "31.50" }) });
    await pushNotification("TOPUP_APPROVED", { amount: "20.00" });
    expect(hasText(money(t, "32.50"))).toBe(true);
    expect(mockApi.calls("GET /wallet").length).toBeGreaterThanOrEqual(2);
    expect(mockApi.calls("GET /wallet/transactions").length).toBeGreaterThanOrEqual(2);
  });

  it("W7b: a notification that is not about money does not reload the wallet", async () => {
    const t = makeTr("en");
    await atWallet("en", t);
    const before = mockApi.calls("GET /wallet").length;
    await pushNotification("TICKET_RECEIVED", { ticketId: 5 });
    expect(mockApi.calls("GET /wallet")).toHaveLength(before);
  });

  it("W7c: a driver's wallet works the same (the role changes nothing here)", async () => {
    const t = makeTr("en");
    await startApp("en");
    await signInAs(t, { lastMode: "driver" });
    await press(t("Charge account", "شحن المحفظة"));
    expect(isAt.wallet(t)).toBe(true);
  });
});
