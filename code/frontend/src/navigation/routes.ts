import type { ScreenId } from "../types";

/**
 * auth:  before sign-in. No header and no tab bar; Back leads to Login.
 * tab:   a root screen. No back arrow; most show the bottom tab bar.
 * stack: a screen opened from another one. It has a back arrow in the header.
 */
type RouteKind = "auth" | "tab" | "stack";

type Route = {
  kind: RouteKind;
  /** Header title [English, Arabic]. Without one the header shows "EcoRide". */
  title?: readonly [string, string];
  /** The tab shown as selected while this screen is open, when the screen has no tab of its own. */
  highlightTab?: ScreenId;
};

/**
 * One entry for every screen. `Record<ScreenId, Route>` makes TypeScript fail when a screen is added
 * to `ScreenId` without an entry here. The full transition table is in docs/ARCHITECTURE.md.
 */
export const routes: Record<ScreenId, Route> = {
  login: { kind: "auth" },
  signup: { kind: "auth" },
  otp: { kind: "auth" },
  forgot: { kind: "auth" },
  home: { kind: "tab" },
  // the passenger's ride search (docs/Archive/PASSENGER_UI_PLAN.md): the pick-up and the drop-off on the full-screen map, then the day and the results
  searchPickUp: { kind: "stack", title: ["Choose the pick-up", "اختر نقطة الانطلاق"] },
  searchDropOff: { kind: "stack", title: ["Choose the drop-off", "اختر الوجهة"] },
  rides: { kind: "stack", title: ["Find a ride", "ابحث عن رحلة"] },
  // the passenger's trip map (the driver's route and live position); it was the passenger's Map tab
  map: { kind: "stack", title: ["Your trip", "رحلتك"] },
  settings: { kind: "tab" },
  driverHome: { kind: "tab" },
  // Activity (both roles): trips waiting for a rating, then the rides driven or the trips taken (it replaced Ride history)
  activity: { kind: "tab" },
  // Passenger requests is reached from Driver home and has no tab of its own, so the driver's Home
  // tab is shown as selected (DI-09).
  requests: { kind: "tab", title: ["Passenger requests", "طلبات الركاب"], highlightTab: "driverHome" },
  rideDetail: { kind: "stack", title: ["Ride details", "تفاصيل الرحلة"] },
  booking: { kind: "stack", title: ["Booking", "الحجز"] },
  wallet: { kind: "stack", title: ["Wallet", "المحفظة"] },
  alerts: { kind: "stack", title: ["Notifications", "الإشعارات"] },
  profile: { kind: "stack", title: ["Personal information", "المعلومات الشخصية"] },
  security: { kind: "stack", title: ["Password & security", "كلمة المرور والأمان"] },
  changePassword: { kind: "stack", title: ["Change password", "تغيير كلمة المرور"] },
  changePhone: { kind: "stack", title: ["Change phone number", "تغيير رقم الهاتف"] },
  deleteAccount: { kind: "stack", title: ["Delete account", "حذف الحساب"] },
  support: { kind: "stack", title: ["Help & support", "المساعدة والدعم"] },
  driverApply: { kind: "stack", title: ["Become a driver", "انضم كسائق"] },
  ridePickStart: { kind: "stack", title: ["Choose the start", "اختر نقطة الانطلاق"] },
  ridePickEnd: { kind: "stack", title: ["Choose the destination", "اختر الوجهة"] },
  ridePickStop: { kind: "stack", title: ["Choose a stop", "اختر محطة"] },
  rideRoute: { kind: "stack", title: ["Your route", "مسارك"] },
  offerRide: { kind: "stack", title: ["Create a ride", "إنشاء رحلة"] },
  editRide: { kind: "stack", title: ["Edit ride", "تعديل الرحلة"] },
  driverRide: { kind: "stack", title: ["My ride", "رحلتي"] },
  // the driver's ride in progress (GPS, each passenger's next step, End ride); it was the driver's Map tab
  activeRide: { kind: "stack", title: ["Active ride", "الرحلة الجارية"] },
  // Messages is a tab for both roles
  chat: { kind: "tab", title: ["Messages", "الرسائل"] },
  // one conversation, opened from the list, from Home or Booking (passenger) or from My ride (driver)
  conversation: { kind: "stack", title: ["Messages", "الرسائل"] },
  ticket: { kind: "stack", title: ["Support request", "طلب الدعم"] },
};

export const isAuthScreen = (screen: ScreenId): boolean => routes[screen].kind === "auth";

/** The header shows a back arrow (and hardware Back goes back) on stack screens. */
export const showsBackArrow = (screen: ScreenId): boolean => routes[screen].kind === "stack";

export const showsTabBar = (screen: ScreenId): boolean => routes[screen].kind === "tab";

export const routeTitle = (screen: ScreenId): readonly [string, string] | undefined => routes[screen].title;

/** The screen whose tab is shown as selected: the screen itself, or its `highlightTab`. */
export const activeTab = (screen: ScreenId): ScreenId => routes[screen].highlightTab ?? screen;
