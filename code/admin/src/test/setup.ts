import '@testing-library/jest-dom/vitest';
import { notifications } from '@mantine/notifications';
import { cleanup } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach } from 'vitest';
import { installFakeSockets } from './fakeSocket';
import { server } from './server';

// Mantine and the router use browser APIs that jsdom does not have.
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  }),
});
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
window.ResizeObserver = ResizeObserverStub;
window.HTMLElement.prototype.scrollIntoView = () => undefined;
// axe-core asks for a canvas to measure colours; jsdom has none and would print a warning for it
window.HTMLCanvasElement.prototype.getContext = () => null;

// jsdom has no object URLs: a counter gives each file its own address, so a test can see that the viewer revokes it
let objectUrlCount = 0;
URL.createObjectURL = () => `blob:test/${(objectUrlCount += 1)}`;
URL.revokeObjectURL = () => undefined;

// One mock API server for every test file. An API call nobody mocked fails the test, so a screen can never reach the real network.
beforeAll(() => {
  server.listen({ onUnhandledFrame: 'error' });
});
// No test opens a real connection: the app gets a fake socket that the test drives.
beforeEach(() => {
  installFakeSockets();
});
afterEach(() => {
  cleanup();
  notifications.clean(); // Mantine keeps toasts in a global store: one test's toast must not appear in the next
  server.resetHandlers();
  server.events.removeAllListeners();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
});
afterAll(() => {
  server.close();
});
