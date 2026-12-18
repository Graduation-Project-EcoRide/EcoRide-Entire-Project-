import { useEffect, useRef, useState, type ComponentRef } from "react";
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import DateTimePicker, { DateTimePickerAndroid } from "@react-native-community/datetimepicker";
import { formatDate, toDateOnly } from "../api/format";
import { useLocale } from "../i18n/LocaleContext";
import { useAccent } from "../state/SessionContext";
import { palette, radius } from "../theme";
import { Button, Txt } from "./primitives";
import { AppIcon } from "./shared";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOURS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
/** The minutes offered: every 5 minutes (no free typing). */
const MINUTES = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55] as const;
const HALVES = ["am", "pm"] as const;
const STEP_MS = 5 * 60_000;
/** The day chips of the sheet: at most this many, the rest through "Other date" (the system calendar). */
const STRIP_DAYS = 8;
/** The wheels: one row is this high, five rows are seen, the middle one is the choice. */
const ITEM = 46;
const VISIBLE = 5;

type Half = (typeof HALVES)[number];
type Tr = (en: string, ar: string) => string;

const pad = (n: number) => String(n).padStart(2, "0");
const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const to12 = (hour24: number) => (hour24 % 12 === 0 ? 12 : hour24 % 12);
const halfOf = (hour24: number): Half => (hour24 < 12 ? "am" : "pm");
const halfText = (half: Half, tr: Tr) => (half === "am" ? tr("AM", "صباحاً") : tr("PM", "مساءً"));
const timeText = (hour12: number, minute: number, half: Half, tr: Tr) => `${hour12}:${pad(minute)} ${halfText(half, tr)}`;
const hour24Of = (hour12: number, half: Half) => (hour12 % 12) + (half === "pm" ? 12 : 0);

/** The day, the hour (1-12), the minute and AM or PM put together, in the phone's own time (as the system dialogs did). */
const build = (day: Date, hour12: number, minute: number, half: Half) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour24Of(hour12, half), minute, 0, 0);

/** Where the sheet starts without a value: the first allowed 5 minutes (a ride), or the last allowed 5 minutes (a past transfer). */
function startValue(minimumDate?: Date, maximumDate?: Date): Date {
  if (minimumDate) return new Date(Math.ceil(minimumDate.getTime() / STEP_MS) * STEP_MS);
  if (maximumDate) return new Date(Math.floor(maximumDate.getTime() / STEP_MS) * STEP_MS);
  return new Date(Math.ceil(Date.now() / STEP_MS) * STEP_MS);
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

/** What the field shows once chosen: "Thu 18 Dec 2026 · 7:30 PM" (12-hour, so AM and PM are always visible). */
function fieldText(date: Date, tr: Tr, rtl: boolean): string {
  return `${formatDate(toDateOnly(date), rtl)} · ${timeText(to12(date.getHours()), date.getMinutes(), halfOf(date.getHours()), tr)}`;
}

type WheelItem<T> = { value: T; text: string; label: string; enabled: boolean };

/**
 * One wheel of the alarm style: a column that scrolls up and down and snaps so one row sits in the middle band.
 * A row that is not allowed is grey: if the wheel stops on it, it moves to the nearest allowed row. A tap on a row
 * moves the wheel to it (this also is how screen readers choose).
 */
function Wheel<T extends string | number>({
  items,
  value,
  onChange,
  group,
  flex = 1,
}: {
  items: WheelItem<T>[];
  value: T;
  onChange: (value: T) => void;
  group: string;
  flex?: number;
}) {
  const accent = useAccent();
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const index = Math.max(0, items.findIndex((item) => item.value === value));

  // follow the value when the sheet changes it (a new day, a snap back), without a visible jump when the user just scrolled there
  useEffect(() => {
    if (Math.abs(offset.current - index * ITEM) > 1) ref.current?.scrollTo({ y: index * ITEM, animated: false });
  }, [index]);

  const moveTo = (i: number) => {
    const item = items[i];
    if (!item) return;
    offset.current = i * ITEM;
    ref.current?.scrollTo({ y: i * ITEM, animated: true });
    onChange(item.value);
  };

  const settle = (y: number) => {
    const wanted = Math.min(items.length - 1, Math.max(0, Math.round(y / ITEM)));
    if (items[wanted]?.enabled) {
      offset.current = wanted * ITEM;
      onChange(items[wanted].value);
      return;
    }
    let best = -1;
    items.forEach((item, i) => {
      if (item.enabled && (best < 0 || Math.abs(i - wanted) < Math.abs(best - wanted))) best = i;
    });
    if (best >= 0) moveTo(best);
    else ref.current?.scrollTo({ y: index * ITEM, animated: true });
  };

  const onEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => settle(event.nativeEvent.contentOffset.y);
  const onDragEnd = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    // a drag that lets go with speed goes on rolling: the end of the roll settles it
    if (Math.abs(event.nativeEvent.velocity?.y ?? 0) < 0.05) settle(event.nativeEvent.contentOffset.y);
  };

  return (
    <View style={{ flex }} accessibilityLabel={group}>
      <ScrollView
        ref={ref}
        style={styles.wheel}
        contentContainerStyle={{ paddingVertical: ITEM * Math.floor(VISIBLE / 2) }}
        contentOffset={{ x: 0, y: index * ITEM }}
        showsVerticalScrollIndicator={false}
        nestedScrollEnabled
        snapToInterval={ITEM}
        decelerationRate="fast"
        scrollEventThrottle={16}
        onScroll={(event) => {
          offset.current = event.nativeEvent.contentOffset.y;
        }}
        onMomentumScrollEnd={onEnd}
        onScrollEndDrag={onDragEnd}
      >
        {items.map((item, i) => {
          const selected = item.value === value;
          return (
            <Pressable
              key={String(item.value)}
              accessibilityRole="radio"
              accessibilityLabel={item.label}
              accessibilityState={{ selected, disabled: !item.enabled }}
              disabled={!item.enabled}
              onPress={() => moveTo(i)}
              style={styles.wheelItem}
            >
              <Txt size={selected ? 24 : 18} weight={selected ? "800" : "600"} color={selected ? accent.main : item.enabled ? palette.text : palette.placeholder}>
                {item.text}
              </Txt>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

/**
 * The bottom sheet, in the style of a phone's alarm: a day strip, then three wheels (hour, minute, AM / PM) and Confirm.
 * Only allowed choices can rest in the middle: a day, hour, minute or AM / PM outside the limits is grey and snaps back, and
 * Confirm stays off until the whole choice is allowed. The choice is shown in large type at the top.
 */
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
  const [hour, setHour] = useState(() => to12(initial.getHours()));
  const [minute, setMinute] = useState(() => Math.floor(initial.getMinutes() / 5) * 5);
  const [half, setHalf] = useState<Half>(() => halfOf(initial.getHours()));
  const row = rtl && { flexDirection: "row-reverse" as const };

  const allowed = (date: Date) => !(minimumDate && date < minimumDate) && !(maximumDate && date > maximumDate);
  const slotOk = (d: Date, h: number, m: number, hf: Half) => allowed(build(d, h, m, hf));
  const hourOk = (d: Date, h: number, hf: Half) => MINUTES.some((m) => slotOk(d, h, m, hf));
  const halfOk = (d: Date, hf: Half) => HOURS.some((h) => hourOk(d, h, hf));
  const dayOk = (d: Date) => HALVES.some((hf) => halfOk(d, hf));

  const chosen = build(day, hour, minute, half);
  const valid = allowed(chosen);
  const strip = stripDays(minimumDate, maximumDate);
  const days = strip.some((d) => sameDay(d, day)) ? strip : [...strip, day];

  /** The allowed time nearest to the current choice on `d` (only among the hours / halves `keep` accepts); nothing if none. */
  const nearest = (d: Date, keep: (h: number, hf: Half) => boolean) => {
    const target = build(d, hour, minute, half).getTime();
    let best: { h: number; m: number; hf: Half } | null = null;
    let bestGap = Infinity;
    for (const hf of HALVES)
      for (const h of HOURS)
        if (keep(h, hf))
          for (const m of MINUTES)
            if (slotOk(d, h, m, hf)) {
              const gap = Math.abs(build(d, h, m, hf).getTime() - target);
              if (gap < bestGap) {
                best = { h, m, hf };
                bestGap = gap;
              }
            }
    return best;
  };
  const apply = (found: { h: number; m: number; hf: Half } | null) => {
    if (!found) return;
    setHour(found.h);
    setMinute(found.m);
    setHalf(found.hf);
  };

  const chooseDay = (next: Date) => {
    setDay(next);
    if (!slotOk(next, hour, minute, half)) apply(nearest(next, () => true));
  };
  const chooseHour = (h: number) => {
    setHour(h);
    if (!slotOk(day, h, minute, half)) apply(nearest(day, (hh, hf) => hh === h && hf === half));
  };
  const chooseHalf = (hf: Half) => {
    setHalf(hf);
    if (!slotOk(day, hour, minute, hf)) apply(nearest(day, (_h, hh) => hh === hf));
  };

  const otherDate = () => {
    DateTimePickerAndroid.open({
      value: day,
      mode: "date",
      ...(maximumDate ? { maximumDate } : {}),
      ...(minimumDate ? { minimumDate } : {}),
      onValueChange: (_event, picked) => chooseDay(startOfDay(picked)),
    });
  };

  const hourItems: WheelItem<number>[] = HOURS.map((h) => ({ value: h, text: String(h), label: tr(`Hour ${h}`, `الساعة ${h}`), enabled: hourOk(day, h, half) }));
  const minuteItems: WheelItem<number>[] = MINUTES.map((m) => ({ value: m, text: pad(m), label: tr(`Minute ${pad(m)}`, `الدقيقة ${pad(m)}`), enabled: slotOk(day, hour, m, half) }));
  const halfItems: WheelItem<Half>[] = HALVES.map((hf) => ({ value: hf, text: halfText(hf, tr), label: halfText(hf, tr), enabled: halfOk(day, hf) }));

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

          {/* the whole choice in words, large, so it is read before Confirm */}
          <View style={[styles.summary, { backgroundColor: valid ? accent.soft : palette.surfaceSoft }]}>
            <Txt size={14} weight="600" color={valid ? accent.main : palette.muted}>{longDay(day, rtl)}</Txt>
            <Txt size={32} weight="800" color={valid ? accent.main : palette.muted}>{timeText(hour, minute, half, tr)}</Txt>
          </View>

          <Txt size={12} weight="700" color={palette.muted}>{tr("DAY", "اليوم")}</Txt>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.dayRow, row]}>
            {days.map((d) => {
              const selected = sameDay(d, day);
              const enabled = dayOk(d);
              return (
                <Pressable
                  key={d.getTime()}
                  accessibilityRole="radio"
                  accessibilityState={{ selected, disabled: !enabled }}
                  disabled={!enabled}
                  onPress={() => chooseDay(d)}
                  style={[styles.dayChip, selected && { backgroundColor: accent.main, borderColor: accent.main }, !enabled && styles.dayChipOff]}
                >
                  <Txt size={13} weight="700" color={selected ? palette.white : enabled ? palette.text : palette.placeholder}>{dayLabel(d, tr, rtl)}</Txt>
                </Pressable>
              );
            })}
            <Pressable accessibilityRole="button" accessibilityLabel={tr("Other date", "تاريخ آخر")} onPress={otherDate} style={[styles.dayChip, styles.otherChip, row]}>
              <AppIcon name="calendar-outline" color={palette.muted} size={16} />
              <Txt size={13} weight="700" color={palette.muted}>{tr("Other date", "تاريخ آخر")}</Txt>
            </Pressable>
          </ScrollView>

          {/* the three wheels; the band behind them marks the row that is chosen */}
          <View style={styles.wheels}>
            <View pointerEvents="none" style={[styles.band, { backgroundColor: accent.soft }]} />
            <Wheel group={tr("Hour", "الساعة")} items={hourItems} value={hour} onChange={chooseHour} />
            <View pointerEvents="none" style={styles.colon}>
              <Txt size={24} weight="800" color={accent.main}>:</Txt>
            </View>
            <Wheel group={tr("Minute", "الدقيقة")} items={minuteItems} value={minute} onChange={setMinute} />
            <Wheel group={tr("AM or PM", "صباحاً أو مساءً")} items={halfItems} value={half} onChange={chooseHalf} flex={1.1} />
          </View>

          {valid ? null : (
            <Txt size={12} weight="600" color={palette.warning}>
              {minimumDate && chosen < minimumDate
                ? tr("This time is too early. Choose a later one.", "هذا الوقت مبكر جداً. اختر وقتاً لاحقاً.")
                : tr("This time is too late. Choose an earlier one.", "هذا الوقت متأخر جداً. اختر وقتاً أبكر.")}
            </Txt>
          )}

          <View style={[styles.actions, row]}>
            <View style={{ flex: 1 }}>
              <Button title={tr("Cancel", "إلغاء")} secondary onPress={onClose} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={tr("Confirm", "تأكيد")} disabled={!valid} onPress={() => onConfirm(chosen)} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * The sheet for a day only within a short range (the passenger's search: today up to 7 days ahead): the same alarm style with
 * one wheel of days, the choice in large type above it, then Confirm. Every day of the range is allowed.
 */
function DaySheet({
  title,
  initial,
  first,
  last,
  onConfirm,
  onClose,
}: {
  title: string;
  initial: Date;
  first: Date;
  last: Date;
  onConfirm: (day: Date) => void;
  onClose: () => void;
}) {
  const { tr, rtl } = useLocale();
  const accent = useAccent();
  const row = rtl && { flexDirection: "row-reverse" as const };
  const count = Math.round((startOfDay(last).getTime() - startOfDay(first).getTime()) / DAY_MS) + 1;
  const all = Array.from({ length: Math.max(count, 1) }, (_, i) => addDays(startOfDay(first), i));
  const [day, setDay] = useState(() => all.find((d) => sameDay(d, initial))?.getTime() ?? (all[0] as Date).getTime());
  const items: WheelItem<number>[] = all.map((d) => ({ value: d.getTime(), text: dayLabel(d, tr, rtl), label: longDay(d, rtl), enabled: true }));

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

          <View style={[styles.summary, { backgroundColor: accent.soft }]}>
            <Txt size={22} weight="800" color={accent.main}>{longDay(new Date(day), rtl)}</Txt>
          </View>

          <View style={styles.wheels}>
            <View pointerEvents="none" style={[styles.band, { backgroundColor: accent.soft }]} />
            <Wheel group={tr("Day", "اليوم")} items={items} value={day} onChange={setDay} />
          </View>

          <View style={[styles.actions, row]}>
            <View style={{ flex: 1 }}>
              <Button title={tr("Cancel", "إلغاء")} secondary onPress={onClose} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title={tr("Confirm", "تأكيد")} onPress={() => onConfirm(new Date(day))} />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * A date and time (a CliQ transfer time, a ride's departure), or with `dateOnly` just a date (a licence's expiry, the day of a
 * search). On Android a date and time opens EcoRide's own sheet (day chips and three alarm-style wheels: hour, 5-minute steps,
 * AM / PM; anything outside `minimumDate` / `maximumDate` cannot be chosen; "Other date" is the system calendar). A date alone
 * within a month (both limits given, as in the search) opens the same style with one wheel of days; a far date (a licence's
 * expiry) opens the system calendar. iOS shows the compact inline picker. The screen's own checks still decide.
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

  // a day within a month, with both ends known (the search): the wheel of days
  const shortRange = dateOnly && minimumDate && maximumDate && (startOfDay(maximumDate).getTime() - startOfDay(minimumDate).getTime()) / DAY_MS <= 31;

  const openAndroid = () => {
    if (!dateOnly || shortRange) {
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
          minuteInterval={dateOnly ? 1 : 5}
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
          <AppIcon name="chevron-down" color={palette.placeholder} size={18} />
        </Pressable>
      )}
      {open && shortRange && minimumDate && maximumDate ? (
        <DaySheet
          title={label}
          initial={value ?? minimumDate}
          first={minimumDate}
          last={maximumDate}
          onClose={() => setOpen(false)}
          onConfirm={(day) => {
            setOpen(false);
            onChange(day);
          }}
        />
      ) : open ? (
        <DateTimeSheet
          title={label}
          initial={value && (!minimumDate || value >= minimumDate) && (!maximumDate || value <= maximumDate) ? value : startValue(minimumDate, maximumDate)}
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
    paddingVertical: 10,
    paddingHorizontal: 16,
    alignItems: "center",
  },
  dayRow: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 2,
  },
  dayChip: {
    minHeight: 42,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: palette.line,
    backgroundColor: palette.white,
    paddingHorizontal: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  dayChipOff: {
    backgroundColor: palette.surfaceSoft,
    borderColor: palette.surfaceSoft,
  },
  otherChip: {
    flexDirection: "row",
    gap: 6,
    borderStyle: "dashed",
  },
  // the wheels read left to right (hour : minute AM) in both languages, like a phone's alarm
  wheels: {
    flexDirection: "row",
    alignItems: "flex-start",
    height: ITEM * VISIBLE,
    marginTop: 2,
  },
  band: {
    position: "absolute",
    left: 0,
    right: 0,
    top: ITEM * Math.floor(VISIBLE / 2),
    height: ITEM,
    borderRadius: radius.medium,
  },
  wheel: {
    height: ITEM * VISIBLE,
  },
  wheelItem: {
    height: ITEM,
    alignItems: "center",
    justifyContent: "center",
  },
  colon: {
    width: 14,
    height: ITEM,
    marginTop: ITEM * Math.floor(VISIBLE / 2),
    alignItems: "center",
    justifyContent: "center",
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 4,
  },
});
