import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { mockError, mockJson, mockNetworkError } from '../test/mockApi';
import { API_BASE_URL, client, getAuthToken, setAuthToken, toApiError, unwrap } from './client';
import { ApiError } from './errors';

afterEach(() => {
  setAuthToken(null);
});

const ME = { data: { id: 2, fullName: 'Support Admin', username: 'support', role: 'support' as const } };

describe('the typed client', () => {
  it('asks the backend origin and returns the body', async () => {
    mockJson('get', '/api/v1/admin/me', 200, ME);
    const body = await unwrap(client.GET('/api/v1/admin/me'));
    expect(body.data.username).toBe('support');
    expect(API_BASE_URL).toBe('http://localhost:3000');
  });

  it('sends the admin token as a Bearer header, and nothing when signed out', async () => {
    const seen: (string | null)[] = [];
    server.use(
      http.get(`${API_BASE_URL}/api/v1/admin/me`, ({ request }) => {
        seen.push(request.headers.get('Authorization'));
        return HttpResponse.json(ME);
      }),
    );
    await unwrap(client.GET('/api/v1/admin/me'));
    setAuthToken('abc.def.ghi');
    expect(getAuthToken()).toBe('abc.def.ghi');
    await unwrap(client.GET('/api/v1/admin/me'));
    expect(seen).toEqual([null, 'Bearer abc.def.ghi']);
  });

  it('never puts the token in the address', async () => {
    const urls: string[] = [];
    server.use(
      http.get(`${API_BASE_URL}/api/v1/admin/me`, ({ request }) => {
        urls.push(request.url);
        return HttpResponse.json(ME);
      }),
    );
    setAuthToken('secret-token');
    await unwrap(client.GET('/api/v1/admin/me'));
    expect(urls.join()).not.toContain('secret-token');
  });

  it('turns the backend error envelope into an ApiError with status, code, message and details', async () => {
    mockError('post', '/api/v1/admin/auth/login', 401, 'INVALID_CREDENTIALS', 'Wrong username or password', { attemptsLeft: 3 });
    const error = await unwrap(client.POST('/api/v1/admin/auth/login', { body: { username: 'x', password: 'y' } })).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS', message: 'Wrong username or password', details: { attemptsLeft: 3 } });
  });

  it('turns a network failure into the one ApiError NETWORK_ERROR with status 0', async () => {
    mockNetworkError('get', '/api/v1/admin/me');
    const error = await unwrap(client.GET('/api/v1/admin/me')).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('does not trust an error body that is not the backend envelope (a proxy page, for example)', async () => {
    server.use(http.get(`${API_BASE_URL}/api/v1/admin/me`, () => new HttpResponse('<html>Bad gateway</html>', { status: 502, headers: { 'Content-Type': 'text/html' } })));
    const error = await unwrap(client.GET('/api/v1/admin/me')).catch((e: unknown) => e);
    expect(error).toMatchObject({ status: 502, code: 'UNEXPECTED_RESPONSE' });
  });
});

describe('toApiError', () => {
  it('reads an envelope, and anything else is UNEXPECTED_RESPONSE', () => {
    expect(toApiError(409, { error: { code: 'NOT_PENDING', message: 'm' } })).toMatchObject({ status: 409, code: 'NOT_PENDING', message: 'm' });
    expect(toApiError(500, null).code).toBe('UNEXPECTED_RESPONSE');
    expect(toApiError(500, 'text').code).toBe('UNEXPECTED_RESPONSE');
    expect(toApiError(500, { error: 'x' }).code).toBe('UNEXPECTED_RESPONSE');
    expect(toApiError(500, { error: { message: 'no code' } }).code).toBe('UNEXPECTED_RESPONSE');
  });
});
