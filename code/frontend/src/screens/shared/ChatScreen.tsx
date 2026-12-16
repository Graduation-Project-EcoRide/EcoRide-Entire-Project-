import { useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { listMyBookings, type Booking } from "../../api/bookings";
import { errorMessage } from "../../api/errors";
import { formatDateTime } from "../../api/format";
import { listUpcomingRides } from "../../api/rides";
import { listRideBookings } from "../../api/requests";
import { PersonLine } from "../../bookings";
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

/** The conversations of a passenger: the active bookings whose chat is open (accepted). */
async function passengerConversations(): Promise<Booking[]> {
  return (await listMyBookings("active")).filter((booking) => booking.chatOpen);
}

/** One conversation per accepted booking; a card opens it. */
function Conversations({ isDriver }: { isDriver: boolean }) {
  const { tr, rtl } = useLocale();
  const { go } = useNavigation();
  const { setChatBookingId } = useAppState();
  const { data, error } = useServerData(isDriver ? driverConversations : passengerConversations, {
    events: ["booking:updated", "ride:updated"],
    notifications: /^(BOOKING_|CHAT_MESSAGE|RIDE_)/,
  });
  return (
    <>
      {error && data === null ? <Notice>{errorMessage(error, tr)}</Notice> : null}
      {data?.length === 0 ? (
        <Txt size={14} color={palette.muted}>
          {isDriver ? tr("No conversations yet. One starts when you accept a request.", "لا توجد محادثات بعد. تبدأ المحادثة عند قبولك لطلب.") : tr("No conversations yet. One opens when a driver accepts your request.", "لا توجد محادثات بعد. تُفتح المحادثة عندما يقبل سائق طلبك.")}
        </Txt>
      ) : null}
      {(data ?? []).map((booking) => (
        <Card key={booking.id} onPress={() => { setChatBookingId(booking.id); go("conversation"); }}>
          <PersonLine person={isDriver ? booking.passenger : booking.ride.driver} trailing={<AppIcon name={rtl ? "chevron-back" : "chevron-forward"} color={palette.muted} size={18} />} />
          <View style={{ gap: 2 }}>
            <Txt size={13} color={palette.muted} style={{ textAlign: rtl ? "right" : "left" }}>{booking.pickup.address} → {booking.dropoff.address}</Txt>
            {booking.ride.departureAt ? <Txt size={12} color={palette.muted}>{formatDateTime(booking.ride.departureAt, rtl)}</Txt> : null}
          </View>
        </Card>
      ))}
    </>
  );
}

type Section = "passengers" | "requests";

/** The two sections of the driver's Messages: a pill switch with the count of each. */
function SectionSwitch({ value, onSelect, requests }: { value: Section; onSelect: (section: Section) => void; requests: number }) {
  const { tr, rtl } = useLocale();
  const accent = useAccent();
  const items: { id: Section; label: string; icon: IconName; count: number }[] = [
    { id: "passengers", label: tr("Passengers", "الركاب"), icon: "chatbubbles-outline", count: 0 },
    { id: "requests", label: tr("Requests", "الطلبات"), icon: "person-add-outline", count: requests },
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
  const [section, setSection] = useState<Section>("passengers");
  const requests = usePendingRequests();
  const waiting = (requests.data ?? []).reduce((sum, entry) => sum + entry.requests.length, 0);
  return (
    <PageScroll onRefresh={() => void requests.reload()}>
      <SectionSwitch value={section} onSelect={setSection} requests={waiting} />
      {section === "passengers" ? <Conversations isDriver /> : <RequestsList requests={requests} />}
    </PageScroll>
  );
}

/**
 * Messages (FR23): one conversation per accepted booking. The backend has no list of conversations, so the list is built from the
 * bookings: the driver's accepted ones on the upcoming rides, the passenger's active ones with the chat open. The driver's page has
 * two sections, the accepted passengers and the requests (docs/DRIVER_UI_PLAN.md).
 */
export function ChatScreen() {
  const { isDriver } = useSession();
  if (isDriver) return <DriverMessages />;
  return (
    <PageScroll>
      <Conversations isDriver={false} />
    </PageScroll>
  );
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
