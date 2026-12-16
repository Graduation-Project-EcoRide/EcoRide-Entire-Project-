/**
 * A replacement for `expo-image-picker` in the smoke tests (installed by __tests__/setup.ts). The photo library is a
 * single canned answer: `mockImagePicker.willPick(...)` or `.willCancel()` before the test presses "Change".
 */
type Asset = { uri: string; mimeType?: string; fileSize?: number };
type Result = { canceled: true } | { canceled: false; assets: Asset[] };

let next: Result = { canceled: true };
const opened: unknown[] = [];

export const mockImagePicker = {
  willPick(asset: Asset) {
    next = { canceled: false, assets: [asset] };
  },
  willCancel() {
    next = { canceled: true };
  },
  /** How many times the library was opened. */
  opened: (): number => opened.length,
  reset() {
    next = { canceled: true };
    opened.length = 0;
  },
};

export const imagePickerMock = {
  launchImageLibraryAsync: async (options: unknown): Promise<Result> => {
    opened.push(options);
    return next;
  },
};
