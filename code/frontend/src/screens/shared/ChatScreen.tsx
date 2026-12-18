import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { listMyBookings, type Booking } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../../api/format";
import { listUpcomingRides } from "../../api/rides";
import { listRideBookings } from "../../api/requests";
import { BookingChip, PersonLine } from "../../bookings";
import { Card, Notice, PageScroll, Txt } from "../../components/primitives";
import { AppIcon } from "../../components/shared";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useAccent, useSession } from "../../state/SessionContext";
import { palette, radius } from "../../theme";
import type { IconName } from "../../types";
import { RequestsList, usePendingRequests } from "../driver/RequestsScreen";

/** The conversations of a driver: the accepted bookings of the upcoming and in-progress rides. */
async function driverConversations(): Promise<Booking[]> {
  const rides = await listUpcomingRides();
  const lists = await Promise.all(rides.map((ride) => (ride.id === undefined ? Promise.resolve([]) : listRideBookings(ride.id, "accepted"))));
  return lists.flat();
}

/** The conversations of a passenger: every request still waiting for an answer (its chat is open since F54), and the bookings with the chat open. */
async function passengerConversations(): Promise<Booking[]> {
  return (await listMyBookings("active")).filter((booking) => booking.status === "pending" || booking.chatOpen);
}

const LIST_EVENTS = { events: ["booking:updated", "ride:updated"], notifications: /^(BOOKING_|CHAT_MESSAGE|RIDE_)/ } as const;

/** One conversation per booking; a card opens it. `empty` is what an empty list says. */
function Conversations({ isDriver, data, error, empty }: { isDriver: boolean; data: Booking[] | null; error: unknown; empty: string }) {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { setChatBookingId } = useAppState();
  return (
    <>
      {error && data === null ? <Notice>{errorMessage(error, tr)}</Notice> : null}
      {data?.length === 0 ? <Txt size={14} color={palette.muted}>{empty}</Txt> : null}
      {(data ?? []).map((booking) => (
        <Card key={booking.id} onPress={() => { setChatBookingId(booking.id); go("conversation"); }}>
          <PersonLine
            person={isDriver ? booking.passenger : booking.ride.driver}
            trailing={isDriver ? <AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.muted} size={18} /> : <BookingChip booking={booking} />}
          />
          <View style={{ gap: 2 }}>
            <Txt size={13} color={palette.muted} style={{ textAlign: rtl ? "right" : "left" }}>{booking.pickup.address} → {booking.dropoff.address}</Txt>
            {booking.ride.departureAt ? <Txt size={12} color={palette.muted}>{formatDateTime(booking.ride.departureAt, rtl)}</Txt> : null}
          </View>
        </Card>
      ))}
    </>
  );
}

type Section = "people" | "requests";

/**
 * The two sections of Messages: a pill switch with the count of requests. The first is the people the user rides with (the
 * driver's passengers, the passenger's drivers), the second the requests waiting for an answer.
 */
function SectionSwitch({ value, onSelect, requests }: { value: Section; onSelect: (section: Section) => void; requests: number }) {
  const { tr, rtl } = useLocale();
  const { isDriver } = useSession();
  const accent = useAccent();
  const items: { id: Section; label: string; icon: IconName; count: number }[] = [
    { id: "people", label: isDriver ? tr("Passengers", "الركاب") : tr("Drivers", "السائقون"), icon: "chatbubbles-outline", count: 0 },
    { id: "requests", label: tr("Requests", "الطلبات"), icon: isDriver ? "person-add-outline" : "hourglass-outline", count: requests },
  ];
  return (
    <View style={[styles.switch, rtl && { flexDirection: "row-reverse" }]}>
      {items.map((item) => {
        const selected = item.id === value;
        return (
          <Pressable
            key={item.id}
            accessibilityRole="button"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            onPress={() => onSelect(item.id)}
            style={[styles.switchItem, rtl && { flexDirection: "row-reverse" }, selected && { backgroundColor: accent.main }]}
          >
            <AppIcon name={item.icon} color={selected ? palette.white : palette.muted} size={18} />
            <Txt size={14} weight="700" color={selected ? palette.white : palette.muted}>{item.label}</Txt>
            {item.count > 0 ? (
              <View style={[styles.badge, { backgroundColor: selected ? palette.white : palette.accentOrange }]}>
                <Txt size={11} weight="800" color={selected ? accent.main : palette.white}>{String(item.count)}</Txt>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** The driver's Messages: the accepted passengers to talk to, and the requests waiting for an answer, as two sections. */
function DriverMessages() {
  const { tr } = useLocale();
  const [section, setSection] = useState<Section>("people");
  const requests = usePendingRequests();
  const people = useServerData(driverConversations, LIST_EVENTS);
  const waiting = (requests.data ?? []).reduce((sum, entry) => sum + entry.requests.length, 0);
  return (
    <PageScroll onRefresh={() => void requests.reload()}>
      <SectionSwitch value={section} onSelect={setSection} requests={waiting} />
      {section === "people" ? (
        <Conversations isDriver data={people.data} error={people.error} empty={tr("No conversations yet. One starts when you accept a request.", "لا توجد محادثات بعد. تبدأ المحادثة عند قبولك لطلب.")} />
      ) : (
        <RequestsList requests={requests} />
      )}
    </PageScroll>
  );
}

/**
 * The passenger's Messages (docs/Archive/PASSENGER_UI_PLAN.md): the drivers of the accepted bookings, and the requests still waiting for
 * the driver's answer, whose chat is open too (F54). Each card opens the conversation.
 */
function PassengerMessages() {
  const { tr } = useLocale();
  const [section, setSection] = useState<Section>("people");
  const all = useServerData(passengerConversations, LIST_EVENTS);
  const pending = all.data?.filter((booking) => booking.status === "pending") ?? null;
  const accepted = all.data?.filter((booking) => booking.status !== "pending") ?? null;
  return (
    <PageScroll onRefresh={() => void all.reload()}>
      <SectionSwitch value={section} onSelect={setSection} requests={pending?.length ?? 0} />
      {section === "people" ? (
        <Conversations isDriver={false} data={accepted} error={all.error} empty={tr("No conversations yet. One opens when a driver accepts your request.", "لا توجد محادثات بعد. تُفتح المحادثة عندما يقبل سائق طلبك.")} />
      ) : (
        <Conversations isDriver={false} data={pending} error={all.error} empty={tr("No requests are waiting for an answer.", "لا توجد طلبات بانتظار الرد.")} />
      )}
    </PageScroll>
  );
}

/**
 * Messages (FR23): one conversation per accepted booking. The backend has no list of conversations, so the list is built from the
 * bookings: the driver's accepted ones on the upcoming rides, the passenger's active ones with the chat open. Both pages have two
 * sections: the people the user rides with, and the requests (docs/Archive/DRIVER_UI_PLAN.md, docs/Archive/PASSENGER_UI_PLAN.md).
 */
export function ChatScreen() {
  const { isDriver } = useSession();
  return isDriver ? <DriverMessages /> : <PassengerMessages />;
}

const styles = StyleSheet.create({
  switch: {
    flexDirection: "row",
    gap: 6,
    padding: 5,
    borderRadius: radius.pill,
    backgroundColor: palette.surfaceSoft,
    borderWidth: 1,
    borderColor: palette.lineFaint,
  },
  switchItem: {
    flex: 1,
    minHeight: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    borderRadius: radius.pill,
  },
  badge: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 5,
    alignItems: "center",
    justifyContent: "center",
  },
});
