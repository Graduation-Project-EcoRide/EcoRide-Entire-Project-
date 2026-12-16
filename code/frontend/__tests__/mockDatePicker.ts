/**
 * A replacement for `@react-native-community/datetimepicker` in the smoke tests (installed by __tests__/setup.ts).
 * `mockDatePicker.willPick(date)` is what the user chooses in both Android dialogs (date, then time); without it
 * the user dismisses the dialog.
 */
type Event = { nativeEvent: { timestamp: number; utcOffset: number } };
type OpenArgs = { mode?: string; onValueChange?: (event: Event, date: Date) => void; onDismiss?: () => void };

let next: Date | null = null;
const opened: string[] = [];

export const mockDatePicker = {
  willPick(date: Date) {
    next = date;
  },
  /** The dialogs that were opened, in order ("date", "time"). */
  opened: (): string[] => [...opened],
  reset() {
    next = null;
    opened.length = 0;
  },
};

export const datePickerMock = {
  __esModule: true,
  default: () => null,
  DateTimePickerAndroid: {
    open: (args: OpenArgs) => {
      opened.push(args.mode ?? "date");
      if (next) args.onValueChange?.({ nativeEvent: { timestamp: next.getTime(), utcOffset: 0 } }, next);
      else args.onDismiss?.();
    },
  },
};
