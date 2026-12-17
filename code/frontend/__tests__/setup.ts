/**
 * Shared setup for every smoke and perf test (package.json "jest" -> setupFilesAfterEnv):
 *  - the backend is the `mockApi` route table (docs/INTEGRATION_ROADMAP.md, Part D), reset before each test;
 *  - the live connection is the fake `socket.io-client` of __tests__/mockSocket.ts, reset before each test;
 *  - the date picker is the fake of __tests__/mockDatePicker.ts;
 *  - the phone's location and the map are the fakes of __tests__/mockDevice.tsx;
 *  - the photo library and the files the app sends are the fakes of __tests__/mockImagePicker.ts and mockFile.ts, and `FormData` records what is appended (as React Native's does);
 *  - expo-secure-store is an in-memory store, emptied before each test (no stored session unless a test adds one);
 *  - the clock is fixed at 10:00 in Jordan (only `Date`; timers keep running), so dates and times in the tests never move;
 *  - a test fails if the app called a route that has no answer set up.
 */
import { afterEach, beforeEach, expect, jest } from "@jest/globals";
import { mockApi } from "./mockApi";
import { mockDatePicker } from "./mockDatePicker";
import { mockDocumentPicker } from "./mockDocumentPicker";
import { mockImagePicker } from "./mockImagePicker";
import { mockLocation, mockMaps } from "./mockDevice";
import { mockSockets } from "./mockSocket";

const mockSecureStore = new Map<string, string>();

jest.mock("expo-secure-store", () => ({
  getItemAsync: async (key: string) => mockSecureStore.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    mockSecureStore.set(key, value);
  },
  deleteItemAsync: async (key: string) => {
    mockSecureStore.delete(key);
  },
}));

jest.mock("socket.io-client", () => require("./mockSocket").socketIoClientMock);

jest.mock("expo-document-picker", () => require("./mockDocumentPicker").documentPickerMock);

jest.mock("expo-location", () => require("./mockDevice").locationMock);

jest.mock("react-native-maps", () => require("./mockDevice").mapsMock);

jest.mock("expo-task-manager", () => require("./mockDevice").taskManagerMock);

jest.mock("expo-image-picker", () => require("./mockImagePicker").imagePickerMock);

jest.mock("@react-native-community/datetimepicker", () => require("./mockDatePicker").datePickerMock);

jest.mock("expo-file-system", () => require("./mockFile").fileSystemMock);

process.env.EXPO_PUBLIC_API_BASE_URL = "http://api.test";

// React Native's FormData keeps what was appended in `_parts` (a file is { uri, name, type }); Node's cannot hold such an object.
class RecordingFormData {
  _parts: [string, unknown][] = [];
  append(name: string, value: unknown) {
    this._parts.push([name, value]);
  }
}
(globalThis as { FormData: unknown }).FormData = RecordingFormData;

// Everything except Date stays real: tests that need fake timers (the OTP countdowns) turn them on themselves.
const KEEP_REAL = [
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "setImmediate", "clearImmediate",
  "nextTick", "queueMicrotask", "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback",
  "cancelIdleCallback", "performance", "hrtime",
] as const;

beforeEach(() => {
  mockApi.reset();
  mockSockets.reset();
  mockImagePicker.reset();
  mockDocumentPicker.reset();
  mockLocation.reset();
  mockMaps.reset();
  mockDatePicker.reset();
  mockSecureStore.clear();
  (globalThis as { fetch: unknown }).fetch = mockApi.fetch;
  jest.useFakeTimers({ now: new Date("2026-12-12T07:00:00Z"), doNotFake: [...KEEP_REAL] });
});

afterEach(() => {
  jest.useRealTimers();
  expect(mockApi.unexpected()).toEqual([]);
});
