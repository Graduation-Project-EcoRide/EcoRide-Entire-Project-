import { useState } from "react";
import { StyleSheet, View } from "react-native";
import type { Place } from "../../api/geo";
import { formatDateTime } from "../../api/format";
import { Card, Field, Notice, RouteLine, Txt } from "../../components/primitives";
import { DateTimeField } from "../../components/DateTimeField";
import { RIDE_MAX_LEAD_MS, RIDE_MIN_LEAD_MS } from "../../constants";
import { useLocale } from "../../i18n/LocaleContext";
import { palette } from "../../theme";
import type { RideDraft } from "../../types";

/**
 * Step 4 of a ride (create and edit): the route chosen on the map in steps 1-3 (shown, not edited here), the departure
 * (90 minutes to 7 days ahead) and the seats (1 to the vehicle's capacity minus 1). `onlySeats` is an edit after a passenger
 * was accepted: the places and the time are fixed and the seats can only grow.
 */
export function RideForm({
  draft,
  onChange,
  maxSeats,
  onlySeats = false,
  minSeats = 1,
}: {
  draft: RideDraft;
  onChange: (draft: RideDraft) => void;
  maxSeats: number;
  onlySeats?: boolean;
  minSeats?: number;
}) {
  const { tr, rtl } = useLocale();
  const [now] = useState(() => Date.now());
  const set = (changes: Partial<RideDraft>) => onChange({ ...draft, ...changes });
  const stops = draft.stops.filter((stop): stop is Place => stop !== null);

  return (
    <>
      <Card>
        {onlySeats ? (
          <Notice>{tr("A passenger was accepted, so the route and the time are fixed. You can only add seats. To change anything else, cancel the ride and create a new one.", "تم قبول راكب، لذلك المسار والوقت ثابتان. يمكنك زيادة المقاعد فقط. لتغيير أي شيء آخر ألغِ الرحلة وأنشئ رحلة جديدة.")}</Notice>
        ) : null}
        <Txt size={16} weight="700" color={palette.teal}>{tr("Route", "المسار")}</Txt>
        <RouteLine from={draft.start?.address ?? "—"} to={draft.end?.address ?? "—"} />
        {stops.map((stop, index) => (
          <Txt key={`${stop.lng},${stop.lat},${index}`} size={12} color={palette.muted}>{tr(`Stop ${index + 1}`, `المحطة ${index + 1}`)}: {stop.address}</Txt>
        ))}
      </Card>
      <Card>
        <View style={[styles.formRow, rtl && { flexDirection: "row-reverse" }]}>
          <View style={{ flex: 1 }}>
            {onlySeats ? (
              <View style={{ gap: 4 }}>
                <Txt size={13} weight="600" color={palette.muted}>{tr("Departure", "المغادرة")}</Txt>
                <Txt size={15}>{draft.departureAt ? formatDateTime(draft.departureAt.toISOString(), rtl) : "—"}</Txt>
              </View>
            ) : (
              <DateTimeField
                label={tr("Departure", "المغادرة")}
                value={draft.departureAt}
                onChange={(departureAt) => set({ departureAt })}
                placeholder={tr("Choose date and time", "اختر التاريخ والوقت")}
                minimumDate={new Date(now + RIDE_MIN_LEAD_MS)}
                maximumDate={new Date(now + RIDE_MAX_LEAD_MS)}
              />
            )}
          </View>
          <View style={{ width: 104 }}>
            <Field label={tr("Seats", "المقاعد")} placeholder="3" value={draft.seats} onChangeText={(seats) => set({ seats })} keyboardType="number-pad" maxLength={1} />
          </View>
        </View>
        <Txt size={12} color={palette.muted}>
          {onlySeats
            ? tr(`Seats: ${minSeats} to ${maxSeats} (more than now, at most the vehicle's seats minus the driver).`, `المقاعد: من ${minSeats} إلى ${maxSeats} (أكثر من الحالي وبحد أقصى مقاعد المركبة ناقص السائق).`)
            : tr(`Seats for passengers: 1 to ${maxSeats} (your vehicle's seats minus you). Leave 90 minutes to 7 days before departure.`, `مقاعد الركاب: من 1 إلى ${maxSeats} (مقاعد مركبتك ناقص السائق). المغادرة بعد 90 دقيقة إلى 7 أيام من الآن.`)}
        </Txt>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  formRow: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
});

