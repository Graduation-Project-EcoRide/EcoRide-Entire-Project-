/**
 * A replacement for `expo-document-picker` in the smoke tests (installed by __tests__/setup.ts). The file picker is a
 * single canned answer: `mockDocumentPicker.willPick(...)` or `.willCancel()` before the test presses a document box.
 */
type Asset = { uri: string; name: string; mimeType?: string; size?: number };
type Result = { canceled: true } | { canceled: false; assets: Asset[] };

let next: Result = { canceled: true };
const opened: unknown[] = [];

export const mockDocumentPicker = {
  /** The user chooses this file (a JPEG of 100 KB unless said otherwise). */
  willPick(asset: Partial<Asset> & { uri: string }) {
    next = { canceled: false, assets: [{ name: asset.uri.split("/").pop() ?? "file", mimeType: "image/jpeg", size: 100_000, ...asset }] };
  },
  willCancel() {
    next = { canceled: true };
  },
  /** How many times the picker was opened. */
  opened: (): number => opened.length,
  reset() {
    next = { canceled: true };
    opened.length = 0;
  },
};

export const documentPickerMock = {
  getDocumentAsync: async (options: unknown): Promise<Result> => {
    opened.push(options);
    return next;
  },
};
