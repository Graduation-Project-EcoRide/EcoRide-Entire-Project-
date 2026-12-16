import { useState } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { formatDate, toDateOnly } from "../api/format";
import { useLocale } from "../i18n/LocaleContext";
import { useAccent } from "../state/SessionContext";
import { palette, radius } from "../theme";
import { Button, Txt } from "./primitives";
import { AppIcon } from "./shared";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
const QUICK_MINUTES = [0, 15, 30, 45] as const;
/** The day chips of the sheet: at most this many, the rest through "Other date" (the system calendar). */
const STRIP_DAYS = 8;

type Half = "am" | "pm";
type Tr = (en: string, ar: string) => string;

const pad = (n: number) => String(n).padStart(2, "0");
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const hour12 = (date: Date) => (date.getHours() % 12 === 0 ? 12 : date.getHours() % 12);
const halfOf = (date: Date): Half => (date.getHours() < 12 ? "am" : "pm");

/** The day, the hour (1-12), the minute and AM or PM put together, in the phone's own time (as the system dialogs did). */
function build(day: Date, hour: number, minute: number, half: Half): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate(), (hour % 12) + (half === "pm" ? 12 : 0), minute, 0, 0);
}

/** Where the sheet starts without a value: the first allowed quarter hour (a ride), or the last allowed five minutes (a past transfer). */
function startValue(minimumDate?: Date, maximumDate?: Date): Date {
  const step = (date: Date, minutes: number, up: boolean) => {
    const ms = minutes * 60_000;
    return new Date((up ? Math.ceil(date.getTime() / ms) : Math.floor(date.getTime() / ms)) * ms);
  };
  if (minimumDate) return step(minimumDate, 15, true);
  if (maximumDate) return step(maximumDate, 5, false);
  return step(new Date(), 15, true);
}

/** The days offered as chips: forwards from the first allowed day, or (a date in the past) backwards from the last one. */
function stripDays(minimumDate?: Date, maximumDate?: Date): Date[] {
  if (minimumDate) {
    const first = startOfDay(minimumDate);
    const last = maximumDate ? startOfDay(maximumDate) : addDays(first, STRIP_DAYS - 1);
    const count = Math.min(STRIP_DAYS, Math.round((last.getTime() - first.getTime()) / DAY_MS) + 1);
    return Array.from({ length: Math.max(count, 1) }, (_, i) => addDays(first, i));
  }
  const last = startOfDay(maximumDate ?? new Date());
  return Array.from({ length: STRIP_DAYS }, (_, i) => addDays(last, -i));
}

function dayLabel(day: Date, tr: Tr, rtl: boolean): string {
  const today = startOfDay(new Date());
  if (sameDay(day, today)) return tr("Today", "اليوم");
  if (sameDay(day, addDays(today, 1))) return tr("Tomorrow", "غداً");
  if (sameDay(day, addDays(today, -1))) return tr("Yesterday", "أمس");
  try {
    return new Intl.DateTimeFormat(rtl ? "ar-JO-u-nu-latn" : "en-GB", { weekday: "short", day: "numeric" }).format(day);
  } catch {
    return String(day.getDate());
  }
}

function longDay(day: Date, rtl: boolean): string {
  try {
    return new Intl.DateTimeFormat(rtl ? "ar-JO-u-nu-latn" : "en-GB", { weekday: "long", day: "numeric", month: "long" }).format(day);
  } catch {
    return day.toDateString();
  }
}

const halfText = (half: Half, tr: Tr) => (half === "am" ? tr("AM", "صباحاً") : tr("PM", "مساءً"));

/** What the field shows once chosen: "Thu 18 Dec 2026 · 7:30 PM" (12-hour, so AM and PM are always visible). */
function fieldText(date: Date, tr: Tr, rtl: boolean): string {
  return `${formatDate(toDateOnly(date), rtl)} · ${hour12(date)}:${pad(date.getMinutes())} ${halfText(halfOf(date), tr)}`;
}

/** The bottom sheet: the choice in large type, the day, the hour, the minute and a large AM / PM switch, then Confirm. */
function DateTimeSheet({
  title,
  initial,
  minimumDate,
  maximumDate,
  onConfirm,
  onClose,
}: {
  title: string;
  initial: Date;
  minimumDate?: Date;
  maximumDate?: Date;
  onConfirm: (date: Date) => void;
  onClose: () => void;
}) {
  const { tr, rtl } = useLocale();
  const accent = useAccent();
  const [day, setDay] = useState(() => startOfDay(initial));
  const [hour, setHour] = useState(() => hour12(initial));
  const [minute, setMinute] = useState(() => initial.getMinutes());
  const [half, setHalf] = useState<Half>(() => halfOf(initial));
  const row = rtl && { flexDirection: "row-reverse" as const };

  const chosen = build(day, hour, minute, half);
  const outside = (minimumDate && chosen < minimumDate) || (maximumDate && chosen > maximumDate);
  const strip = stripDays(minimumDate, maximumDate);
  const days = strip.some((d) => sameDay(d, day)) ? strip : [...strip, day];

  const otherDate = () => {
    DateTimePickerAndroid.open({
      value: day,
      mode: "date",
      ...(maximumDate ? { maximumDate } : {}),
      ...(minimumDate ? { minimumDate } : {}),
      onValueChange: (_event, picked) => setDay(startOfDay(picked)),
    });
  };
  const stepMinute = (by: number) => setMinute((current) => (current + by + 60) % 60);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <Pressable style={{ flex: 1 }} accessibilityLabel={tr("Close", "إغلاق")} onPress={onClose} />
        <View style={styles.sheet} accessibilityViewIsModal>
          <View style={styles.handle} />
          <View style={[styles.headRow, row]}>
            <Txt size={16} weight="800" style={{ flex: 1 }}>{title}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Close", "إغلاق")} onPress={onClose} hitSlop={10}>
              <AppIcon name="close" color={palette.muted} size={24} />
            </Pressable>
          </View>

          {/* the choice, large: the day, then the time with AM or PM beside it */}
          <View style={[styles.summary, { backgroundColor: accent.soft }]}>
            <Txt size={14} weight="600" color={accent.main}>{longDay(day, rtl)}</Txt>
            <View style={[styles.summaryTime, row]}>
              <Txt size={38} weight="800" color={accent.main}>{`${hour}:${pad(minute)}`}</Txt>
              <View style={[styles.summaryHalf, { backgroundColor: accent.main }]}>
                <Txt size={16} weight="800" color={palette.white}>{halfText(half, tr)}</Txt>
              </View>
            </View>
          </View>

          <Txt size={12} weight="700" color={palette.muted}>{tr("DAY", "اليوم")}</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.dayRow, row]}>
            {days.map((d) => {
              const selected = sameDay(d, day);
              return (
                <Pressable
                  key={d.getTime()}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setDay(d)}
                  style={[styles.dayChip, { borderColor: accent.main }, selected && { backgroundColor: accent.main }]}
                >
                  <Txt size={13} weight="700" color={selected ? palette.white : accent.main}>{dayLabel(d, tr, rtl)}</Txt>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Other date", "تاريخ آخر")} onPress={otherDate} style={[styles.dayChip, styles.otherChip, row]}>
              <AppIcon name="calendar-outline" color={palette.muted} size={16} />
              <Txt size={13} weight="700" color={palette.muted}>{tr("Other date", "تاريخ آخر")}</Txt>
            </Pressable>
          </ScrollView>

          <Txt size={12} weight="700" color={palette.muted}>{tr("HOUR", "الساعة")}</Txt>
          <View style={[styles.hourGrid, row]}>
            {HOURS.map((h) => {
              const selected = h === hour;
              return (
                <Pressable
                  key={h}
                  accessibilityRole="radio"
                  accessibilityLabel={tr(`Hour ${h}`, `الساعة ${h}`)}
                  accessibilityState={{ selected }}
                  onPress={() => setHour(h)}
                  style={[styles.hourChip, selected && { backgroundColor: accent.main, borderColor: accent.main }]}
                >
                  <Txt size={16} weight="700" color={selected ? palette.white : palette.text}>{String(h)}</Txt>
                </Pressable>
              );
            })}
          </View>

          <Txt size={12} weight="700" color={palette.muted}>{tr("MINUTE", "الدقيقة")}</Txt>
          <View style={[styles.minuteRow, row]}>
            <View style={[styles.stepper, row]}>
              <Pressable accessibilityRole="button" accessibilityLabel={tr("One minute earlier", "دقيقة أبكر")} onPress={() => stepMinute(-1)} style={styles.stepButton} hitSlop={6}>
                <AppIcon name="remove" color={accent.main} size={20} />
              </Pressable>
              <Txt size={20} weight="800" style={styles.stepValue}>{pad(minute)}</Txt>
              <Pressable accessibilityRole="button" accessibilityLabel={tr("One minute later", "دقيقة لاحقاً")} onPress={() => stepMinute(1)} style={styles.stepButton} hitSlop={6}>
                <AppIcon name="add" color={accent.main} size={20} />
              </Pressable>
            </View>
            <View style={[styles.quickRow, row]}>
              {QUICK_MINUTES.map((m) => {
                const selected = m === minute;
                return (
                  <Pressable
                    key={m}
                    accessibilityRole="radio"
                    accessibilityLabel={tr(`Minute ${pad(m)}`, `الدقيقة ${pad(m)}`)}
                    accessibilityState={{ selected }}
                    onPress={() => setMinute(m)}
                    style={[styles.quickChip, selected && { backgroundColor: accent.main, borderColor: accent.main }]}
                  >
                    <Txt size={13} weight="700" color={selected ? palette.white : palette.text}>{`:${pad(m)}`}</Txt>
                  </Pressable>
                );
              })}
            </View>
          </View>

          {/* AM / PM: two large halves, the chosen one filled, so it cannot be missed */}
          <View style={[styles.halfRow, { borderColor: accent.main }, row]}>
            {(["am", "pm"] as const).map((h) => {
              const selected = h === half;
              return (
                <Pressable
                  key={h}
                  accessibilityRole="radio"
                  accessibilityLabel={halfText(h, tr)}
                  accessibilityState={{ selected }}
                  onPress={() => setHalf(h)}
                  style={[styles.half, selected && { backgroundColor: accent.main }]}
                >
                  <AppIcon name={h === "am" ? "sunny-outline" : "moon-outline"} color={selected ? palette.white : accent.main} size={18} />
                  <Txt size={17} weight="800" color={selected ? palette.white : accent.main}>{halfText(h, tr)}</Txt>
                </Pressable>
              );
            })}
          </View>

          {outside ? (
            <Txt size={12} weight="600" color={palette.warning}>
              {minimumDate && chosen < minimumDate
                ? tr("This time is earlier than allowed.", "هذا الوقت أبكر من المسموح.")
                : tr("This time is later than allowed.", "هذا الوقت أبعد من المسموح.")}
            </Txt>
          ) : null}

          <View style={[styles.actions, row]}>
            <View style={{ flex: 1 }}>
              <Button title={tr("Cancel", "إلغاء")} secondary onPress={onClose} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={tr("Confirm", "تأكيد")} onPress={() => onConfirm(chosen)} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * A date and time (a CliQ transfer time, a ride's departure), or with `dateOnly` just a date (a licence's expiry).
 * On Android a date and time opens EcoRide's own sheet (day chips, hour, minute, a large AM / PM switch; "Other date" is the
 * system calendar), and a date alone the system calendar. iOS shows the compact inline picker. `maximumDate` / `minimumDate`
 * limit the days offered; the screen's own checks still decide (a time outside them is only flagged in the sheet).
 */
export function DateTimeField({
  label,
  value,
  onChange,
  placeholder,
  maximumDate,
  minimumDate,
  dateOnly = false,
}: {
  label: string;
  value: Date | null;
  onChange: (date: Date) => void;
  placeholder: string;
  maximumDate?: Date;
  minimumDate?: Date;
  dateOnly?: boolean;
}) {
  const { rtl, tr } = useLocale();
  const accent = useAccent();
  const [open, setOpen] = useState(false);
  const limits = { ...(maximumDate ? { maximumDate } : {}), ...(minimumDate ? { minimumDate } : {}) };

  const openAndroid = () => {
    if (!dateOnly) {
      setOpen(true);
      return;
    }
    // no choice yet: the dialog opens on the first day allowed, else on the last
    DateTimePickerAndroid.open({
      value: value ?? minimumDate ?? maximumDate ?? new Date(),
      mode: "date",
      ...limits,
      onValueChange: (_event, day) => onChange(day),
    });
  };

  return (
    <View style={styles.wrap}>
      <Txt size={13} weight="600" color={palette.muted}>
        {label}
      </Txt>
      {Platform.OS === "ios" ? (
        <DateTimePicker
          value={value ?? minimumDate ?? maximumDate ?? new Date()}
          mode={dateOnly ? "date" : "datetime"}
          display="compact"
          {...limits}
          onValueChange={(_event, date) => onChange(date)}
          accessibilityLabel={label}
        />
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={openAndroid} style={[styles.field, rtl && { flexDirection: "row-reverse" }]}>
          <AppIcon name={dateOnly ? "calendar-outline" : "time-outline"} color={value ? accent.main : palette.placeholder} size={19} />
          <Txt size={15} weight={value ? "600" : "400"} color={value ? palette.text : palette.placeholder} style={{ flex: 1 }}>
            {value ? (dateOnly ? formatDate(toDateOnly(value), rtl) : fieldText(value, tr, rtl)) : placeholder}
          </Txt>
        </Pressable>
      )}
      {open ? (
        <DateTimeSheet
          title={label}
          initial={value ?? startValue(minimumDate, maximumDate)}
          {...limits}
          onClose={() => setOpen(false)}
          onConfirm={(date) => {
            setOpen(false);
            onChange(date);
          }}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 7,
  },
  // the same look as the text fields (primitives.tsx: input)
  field: {
    minHeight: 54,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.white,
    paddingHorizontal: 17,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  overlay: {
    flex: 1,
    backgroundColor: palette.overlay,
  },
  sheet: {
    backgroundColor: palette.surface,
    borderTopLeftRadius: radius.card,
    borderTopRightRadius: radius.card,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 24,
    gap: 10,
  },
  handle: {
    alignSelf: "center",
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.line,
  },
  headRow: {
    flexDirection: "row",
    alignItems: "center",
  },
  summary: {
    borderRadius: radius.medium,
    paddingVertical: 12,
    paddingHorizontal: 16,
    alignItems: "center",
    gap: 2,
  },
  summaryTime: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  summaryHalf: {
    borderRadius: radius.pill,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  dayRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  dayChip: {
    minHeight: 38,
    borderRadius: radius.pill,
    borderWidth: 1,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  otherChip: {
    flexDirection: "row",
    gap: 6,
    borderColor: palette.line,
    borderStyle: "dashed",
  },
  hourGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    justifyContent: "space-between",
  },
  hourChip: {
    width: "14%",
    aspectRatio: 1,
    maxHeight: 50,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: "center",
    justifyContent: "center",
  },
  minuteRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.line,
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  stepButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: palette.surfaceSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  stepValue: {
    minWidth: 30,
    textAlign: "center",
  },
  quickRow: {
    flexDirection: "row",
    gap: 6,
  },
  quickChip: {
    minWidth: 44,
    minHeight: 36,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.line,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  halfRow: {
    flexDirection: "row",
    borderRadius: radius.pill,
    borderWidth: 2,
    overflow: "hidden",
  },
  half: {
    flex: 1,
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
});
