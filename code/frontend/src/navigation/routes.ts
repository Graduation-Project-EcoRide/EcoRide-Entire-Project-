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
  /** "driver": the tab bar is shown on this screen only for the driver role (the driver's Messages tab). */
  tabBar?: "driver";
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
  rides: { kind: "tab" },
  map: { kind: "tab" },
  settings: { kind: "tab" },
  driverHome: { kind: "tab" },
  // the driver's Activity tab: trips waiting for a rating and the rides driven (docs/DRIVER_UI_PLAN.md)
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
  history: { kind: "stack", title: ["Ride history", "سجل الرحلات"] },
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
  chat: { kind: "stack", title: ["Messages", "الرسائل"], tabBar: "driver" },
  // one conversation, opened from the list, from Home or Booking (passenger) or from My ride (driver)
  conversation: { kind: "stack", title: ["Messages", "الرسائل"] },
  ticket: { kind: "stack", title: ["Support request", "طلب الدعم"] },
};

export const isAuthScreen = (screen: ScreenId): boolean => routes[screen].kind === "auth";

/** The header shows a back arrow (and hardware Back goes back) on stack screens. */
export const showsBackArrow = (screen: ScreenId): boolean => routes[screen].kind === "stack";

export const showsTabBar = (screen: ScreenId, isDriver: boolean): boolean =>
  routes[screen].kind === "tab" || (routes[screen].tabBar === "driver" && isDriver);

export const routeTitle = (screen: ScreenId): readonly [string, string] | undefined => routes[screen].title;

/** The screen whose tab is shown as selected: the screen itself, or its `highlightTab`. */
export const activeTab = (screen: ScreenId): ScreenId => routes[screen].highlightTab ?? screen;
