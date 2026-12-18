import { describe, expect, it, vi } from 'vitest';

const io = vi.hoisted(() => vi.fn(() => ({})));
vi.mock('socket.io-client', () => ({ io }));

import { API_BASE_URL } from '../api/client';

describe('the real connection', () => {
  it('goes to the backend origin and sends the token of the moment of each (re)connection, not the one of the first', async () => {
    // the shared test setup has already loaded the module (with a fake in place), so load it again, now with the mocked socket.io-client
    vi.resetModules();
    const { createSocket, setSocketFactory } = await import('./socketFactory');
    setSocketFactory(null);
    let token: string | null = 'first';
    createSocket(() => token);
    expect(io).toHaveBeenCalledTimes(1);
    const [url, options] = io.mock.calls[0] as unknown as [string, { auth: (cb: (data: { token: string }) => void) => void }];
    expect(url).toBe(API_BASE_URL);
    const handshake = () => {
      let sent = '';
      options.auth((data) => {
        sent = data.token;
      });
      return sent;
    };
    expect(handshake()).toBe('first');
    token = 'after-a-password-change';
    expect(handshake()).toBe('after-a-password-change');
    token = null;
    expect(handshake()).toBe(''); // never "null" or "undefined"
  });
});
