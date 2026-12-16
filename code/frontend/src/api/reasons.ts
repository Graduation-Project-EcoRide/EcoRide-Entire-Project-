/**
 * The backend's rejection reason codes (Finance and Verification) and their text. The server stores a reason as
 * `CODE` or `CODE: note` (code/backend/src/lib/reasons.js); notifications and wallet rows carry it as written.
 */
type Tr = (en: string, ar: string) => string;

const REASONS: Record<string, readonly [en: string, ar: string]> = {
  REFERENCE_NOT_FOUND: ["The reference was not found in the bank records", "لم يُعثر على المرجع في سجلات البنك"],
  AMOUNT_MISMATCH: ["The amount does not match", "المبلغ غير مطابق"],
  PROOF_UNCLEAR: ["The proof is unclear", "الإثبات غير واضح"],
  DOCUMENT_UNREADABLE: ["A document is unreadable", "إحدى الوثائق غير مقروءة"],
  DOCUMENT_EXPIRED: ["A document has expired", "إحدى الوثائق منتهية الصلاحية"],
  DETAILS_MISMATCH: ["The details do not match the documents", "البيانات لا تطابق الوثائق"],
  NOT_ELECTRIC_OR_HYBRID: ["The vehicle is not electric or hybrid", "المركبة ليست كهربائية أو هجينة"],
  PICKUP_TOO_FAR: ["Your pick-up is too far from the route", "موقع انطلاقك بعيد عن المسار"],
  ROUTE_MISMATCH: ["The route does not match", "المسار لا يطابق"],
  SCHEDULE_CHANGE: ["A change of plans", "تغيّر في الخطة"],
  RIDE_FULL: ["The ride filled up", "امتلأت الرحلة"],
  OVERLAP_ACCEPTED: ["You were accepted on another ride at the same time", "تم قبولك في رحلة أخرى في الوقت نفسه"],
  VEHICLE_PROBLEM: ["A vehicle problem", "مشكلة في المركبة"],
  EMERGENCY: ["An emergency", "حالة طارئة"],
  PASSENGER_UNREACHABLE: ["The passenger could not be reached", "تعذّر الوصول إلى الراكب"],
  INSURANCE_INVALID: ["The insurance is not valid", "التأمين غير صالح"],
};

/** A known reason code becomes its text in the language in use, followed by the admin's note; `OTHER: note` is just the note. Free text stays as written. */
export function reasonText(reason: string, tr: Tr): string {
  const match = /^([A-Z][A-Z_]+)(?::\s*(.*))?$/.exec(reason);
  const code = match?.[1];
  if (!code) return reason;
  const note = match[2] ?? "";
  if (code === "OTHER") return note || tr("Other reason", "سبب آخر");
  const label = REASONS[code];
  if (!label) return reason;
  return note ? `${tr(label[0], label[1])}: ${note}` : tr(label[0], label[1]);
}
