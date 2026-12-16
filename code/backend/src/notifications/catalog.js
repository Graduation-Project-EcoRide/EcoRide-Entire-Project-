// Every user notification type, with its English and Arabic text (F13). The push body is "<English> · <Arabic>", the title is "EcoRide",
// and the data payload is { type, ...params } with every value as a string, so the app can open its own localised screen.
// Each phase that sends a new type adds it here AND to docs/socket-events.md (the docs test checks this).
// `single: true` marks a type whose text is the user's own words and is not translated: the body is the English text only.
const TYPES = {
  TEST_NOTIFICATION: { en: () => 'Test notification', ar: () => 'إشعار تجريبي' },

  // Driver verification (B9)
  DRIVER_APPROVED: { en: () => 'Your driver application was approved', ar: () => 'تمت الموافقة على طلبك لتصبح سائقًا' },
  DRIVER_REJECTED: { en: p => `Your driver application was rejected: ${p.reason}`, ar: p => `تم رفض طلبك لتصبح سائقًا: ${p.reason}` },
  RENEWAL_APPROVED: { en: () => 'Your renewed documents were approved', ar: () => 'تمت الموافقة على وثائقك المجددة' },
  RENEWAL_REJECTED: { en: p => `Your renewed documents were rejected: ${p.reason}`, ar: p => `تم رفض وثائقك المجددة: ${p.reason}` },
  VEHICLE_CHANGE_APPROVED: { en: () => 'Your new vehicle was approved', ar: () => 'تمت الموافقة على مركبتك الجديدة' },
  // Rides (B14)
  RIDE_UPDATED: { en: () => 'The details of your requested ride changed', ar: () => 'تغيّرت تفاصيل الرحلة التي طلبتها' },
  BOOKING_CANCELLED_ROUTE_CHANGED: { en: () => "Your request was cancelled because the ride's route changed", ar: () => 'أُلغي طلبك لأن مسار الرحلة تغيّر' },

  // Booking requests (B15)
  BOOKING_REQUEST_RECEIVED: { en: p => `New request from ${p.passengerName} for your ride on ${p.departure}`, ar: p => `طلب جديد من ${p.passengerName} لرحلتك بتاريخ ${p.departure}` },
  BOOKING_CANCELLED_BY_PASSENGER: { en: p => `${p.passengerName} cancelled their booking`, ar: p => `ألغى ${p.passengerName} حجزه` },

  // Answers to booking requests (B16)
  BOOKING_ACCEPTED: { en: () => 'Your request was accepted. Chat with your driver now.', ar: () => 'تم قبول طلبك. يمكنك الآن مراسلة السائق.' },
  BOOKING_REJECTED: { en: () => 'Your request was declined', ar: () => 'تم رفض طلبك' },
  BOOKING_CANCELLED_OVERLAP: { en: () => 'Another request of yours was cancelled because it overlaps your accepted booking', ar: () => 'أُلغي طلب آخر لك لتعارضه مع حجزك المقبول' },
  BOOKING_EXPIRED: { en: () => 'Your request expired without an answer', ar: () => 'انتهت صلاحية طلبك دون رد' },

  // Cancellations (B17)
  PASSENGER_REMOVED: { en: p => `The driver removed you from the ride. Deposit refunded${p.compensation === '1.00' ? ', plus 1.00 JOD compensation' : ''}`, ar: p => `أزالك السائق من الرحلة. تمت إعادة العربون${p.compensation === '1.00' ? '، مع تعويض 1.00 دينار' : ''}` },
  RIDE_CANCELLED: { en: p => `Your ride on ${p.departure} was cancelled by the driver. Deposit refunded${p.compensation === '1.00' ? ', plus 1.00 JOD compensation' : ''}`, ar: p => `ألغى السائق رحلتك بتاريخ ${p.departure}. تمت إعادة العربون${p.compensation === '1.00' ? '، مع تعويض 1.00 دينار' : ''}` },
  DEPOSIT_RECEIVED: { en: p => `You received a 1.00 JOD deposit for booking #${p.bookingId}`, ar: p => `استلمت عربونًا بقيمة 1.00 دينار عن الحجز رقم ${p.bookingId}` },

  // Trip (B18)
  RIDE_STARTED: { en: () => 'Your driver has started the ride. Track them live.', ar: () => 'بدأ السائق الرحلة. تابع موقعه مباشرة.' },

  // The trip (B19)
  DRIVER_ARRIVED: { en: () => 'Your driver has arrived at the pickup point', ar: () => 'وصل السائق إلى نقطة الالتقاء' },
  MARKED_NO_SHOW: { en: p => `You were marked as a no-show. You can dispute this until ${p.disputeUntil}.`, ar: p => `تم تسجيلك كراكب لم يحضر. يمكنك الاعتراض حتى ${p.disputeUntil}.` },
  DROPPED_OFF: { en: p => `You have arrived. Your fare is ${p.fare} JOD.`, ar: p => `وصلت إلى وجهتك. أجرتك ${p.fare} دينار.` },
  TOP_UP_TO_PAY: { en: p => `Top up your wallet to pay your ${p.fare} JOD fare`, ar: p => `اشحن محفظتك لدفع أجرتك البالغة ${p.fare} دينار` },
  CASH_DUE: { en: p => `Please pay ${p.fare} JOD in cash and confirm in the app`, ar: p => `يرجى دفع ${p.fare} دينار نقدًا وتأكيد ذلك في التطبيق` },
  CASH_CONFIRM_REQUEST: { en: p => `Confirm that you received ${p.fare} JOD in cash`, ar: p => `أكّد استلامك ${p.fare} دينار نقدًا` },
  RATE_TRIP: { en: () => 'How was your trip? Rate it now.', ar: () => 'كيف كانت رحلتك؟ قيّمها الآن.' },
  BOOKING_CANCELLED_NOT_BOARDED: { en: () => 'The ride ended before you boarded. Your deposit was refunded.', ar: () => 'انتهت الرحلة قبل صعودك. تمت إعادة العربون.' },

  // Payment disputes (B20)
  PAYMENT_DISPUTED: { en: p => `The cash payment for booking #${p.bookingId} is disputed. Support will review it within 3 days.`, ar: p => `الدفعة النقدية للحجز رقم ${p.bookingId} محل نزاع، وسيراجعها فريق الدعم خلال 3 أيام.` },

  // Chat (B21). The text is the sender's own message, so it is NOT translated: `single` gives the body "name: preview" once, without the Arabic half.
  CHAT_MESSAGE: { single: true, en: p => `${p.senderName}: ${p.preview}`, ar: p => `${p.senderName}: ${p.preview}` },

  // Support (B22, B23)
  TICKET_RECEIVED: { en: p => `We received your request #${p.ticketId}`, ar: p => `استلمنا طلبك رقم ${p.ticketId}` },
  TICKET_RESOLVED: { en: p => `Your request #${p.ticketId} was resolved: ${p.resolution}`, ar: p => `تم حل طلبك رقم ${p.ticketId}: ${p.resolution}` },
  TICKET_UPDATED: { en: p => `Your request #${p.ticketId} was updated`, ar: p => `تم تحديث طلبك رقم ${p.ticketId}` },

  // Support decisions (B23)
  BOOKING_DEFAULTED: { en: p => `Your fare for booking #${p.bookingId} was not paid in time. ${p.debt} JOD is now owed from your wallet.`, ar: p => `لم تُدفع أجرة الحجز رقم ${p.bookingId} في الوقت المحدد. أصبح عليك ${p.debt} دينار في محفظتك.` },
  NO_SHOW_REVERSED: { en: p => `Support reversed the no-show for booking #${p.bookingId}`, ar: p => `ألغى الدعم تسجيل عدم الحضور للحجز رقم ${p.bookingId}` },
  FARE_REFUNDED: { en: p => `Your fare for booking #${p.bookingId} was refunded`, ar: p => `تمت إعادة أجرة الحجز رقم ${p.bookingId}` },

  // Moderation (B24; RIDE_CANCELLED_DRIVER_SUSPENDED is also sent by the re-verification job, B26)
  ACCOUNT_SUSPENDED: { en: p => `Your account was suspended: ${p.reason}`, ar: p => `تم إيقاف حسابك: ${p.reason}` },
  ACCOUNT_BANNED: { en: p => `Your account was banned: ${p.reason}`, ar: p => `تم حظر حسابك: ${p.reason}` },
  ACCOUNT_REINSTATED: { en: () => 'Your account is active again', ar: () => 'أصبح حسابك نشطًا من جديد' },
  RIDE_CANCELLED_DRIVER_SUSPENDED: { en: () => 'Your ride was cancelled because the driver can no longer drive. Deposit refunded.', ar: () => 'أُلغيت رحلتك لأن السائق لم يعد مسموحًا له بالقيادة. تمت إعادة العربون.' },
  RIDE_CANCELLED_BY_SUPPORT: { en: () => 'Your ride was cancelled by EcoRide Support. Deposit refunded.', ar: () => 'ألغى فريق دعم EcoRide رحلتك. تمت إعادة العربون.' },
  BOOKING_CANCELLED_BY_SYSTEM: { en: () => "A passenger's booking was cancelled by EcoRide", ar: () => 'ألغت EcoRide حجز أحد الركاب' },

  // Scheduled jobs (B26)
  RIDE_EXPIRED: { en: p => `Your ride did not start and was cancelled. Deposit refunded${p.compensation === '1.00' ? ', plus 1.00 JOD compensation' : ''}`, ar: p => `لم تبدأ رحلتك وتم إلغاؤها. تمت إعادة العربون${p.compensation === '1.00' ? '، مع تعويض 1.00 دينار' : ''}` },
  RIDE_EXPIRED_DRIVER: { en: () => 'Your ride expired because it was not started', ar: () => 'انتهت رحلتك لأنها لم تبدأ' },
  RIDE_AUTO_ENDED: { en: () => 'Your ride was ended automatically', ar: () => 'تم إنهاء رحلتك تلقائيًا' },
  DEPARTURE_SOON: { en: () => 'Your ride leaves in 15 minutes', ar: () => 'تنطلق رحلتك بعد 15 دقيقة' },
  DEPARTURE_NOW: { en: () => "It's departure time", ar: () => 'حان موعد الانطلاق' },
  END_RIDE_PROMPT: { en: () => 'Have you arrived? End the ride.', ar: () => 'هل وصلت؟ أنهِ الرحلة.' },
  REVERIFY_REMINDER: { en: p => `Renew your driving documents within ${p.days} days (by ${p.date})`, ar: p => `جدّد وثائق القيادة خلال ${p.days} يومًا (قبل ${p.date})` },
  DRIVER_ROLE_SUSPENDED: { en: () => 'Your driver role is suspended until your renewed documents are approved', ar: () => 'تم إيقاف دور السائق حتى تتم الموافقة على وثائقك المجددة' },

  // Finance (B12)
  TOPUP_APPROVED: { en: p => `Your top-up of ${p.amount} JOD was approved`, ar: p => `تمت الموافقة على شحن ${p.amount} دينار` },
  TOPUP_REJECTED: { en: p => `Your top-up was rejected: ${p.reason}`, ar: p => `تم رفض طلب الشحن: ${p.reason}` },
  WITHDRAWAL_COMPLETED: { en: p => `${p.amount} JOD was sent to your CliQ account`, ar: p => `تم تحويل ${p.amount} دينار إلى حساب كليك الخاص بك` },
  WITHDRAWAL_REJECTED: { en: p => `Your withdrawal was rejected: ${p.reason}`, ar: p => `تم رفض طلب السحب: ${p.reason}` },
  DEBT_RECOVERED: { en: p => `${p.amount} JOD from an unpaid fare was paid to you`, ar: p => `تم دفع ${p.amount} دينار لك من أجرة غير مدفوعة` },
  FARE_PAID: { en: p => `The fare of ${p.fare} JOD for booking #${p.bookingId} is paid`, ar: p => `تم دفع أجرة الحجز رقم ${p.bookingId} وقدرها ${p.fare} دينار` },

  // Super Admin (B10)
  MAINTENANCE: { en: p => `Planned maintenance on ${p.when} (Jordan time): ${p.message}`, ar: p => `صيانة مجدولة في ${p.when} (بتوقيت الأردن): ${p.message}` },

  VEHICLE_CHANGE_REJECTED: { en: p => `Your vehicle change was rejected: ${p.reason}`, ar: p => `تم رفض تغيير المركبة: ${p.reason}` },
};

const TITLE = 'EcoRide';

// Returns { title, body, data }. params: any object; its values reach the app as strings.
function render(type, params = {}) {
  const t = TYPES[type];
  if (!t) throw new RangeError(`Unknown notification type: ${type}`);
  const en = t.en(params);
  const body = t.single ? en : `${en} · ${t.ar(params)}`;
  const data = { type };
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null) data[k] = String(v);
  return { title: TITLE, body, data };
}

module.exports = { TYPES, render, TITLE };
